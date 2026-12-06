import { expect, test } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, rpc, startMining } from "./helpers";
import { balanceOf, rusdPerson, serve, snapshot } from "./rusd-helpers";

/** The outside Fiber node that stands in for an app on the dev chain (dev node 3). */
const AGENT = process.env.AGENT_RPC_URL ?? "http://127.0.0.1:21716";

/**
 * Access for apps priced in RUSD. The quote, the invoice it carries and the single-use proof are
 * checked here. The outside dev node (node 3) holds only a CKB channel with the hub, so it cannot
 * pay a RUSD invoice: that refusal is asserted, and the payment proof path is covered for CKB by
 * helper-api.spec.ts. When the phone is away and only the CKB-only helper is on, a RUSD quote is
 * refused before any money is asked for.
 */
test.describe("RUSD access for apps (dev chain)", () => {
  test.skip(onTestnet, "Dev chain only: testnet RUSD is not available yet (faucet)");

  test("an app is quoted in RUSD, the invoice carries the token, and an unpaid quote buys nothing", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(900_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rac", errors);
    const page = creator.page;
    await page.goto("/home/add");
    await page.getByRole("button", { name: /^Shop item/ }).click();
    await page.getByLabel("Item name").fill("Winter sticker pack");
    await page.getByRole("button", { name: "Save and put it on my page" }).click();
    await expect(page.getByTestId("home-shop-block")).toBeVisible({ timeout: 60_000 });
    await page.goto("/home/add");
    await page.getByRole("button", { name: /^Access for apps/ }).click();
    await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/);
    const address = new URL((await page.getByTestId("api-address").textContent())!).pathname;
    await page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await page.getByLabel("Price per request (RUSD)").fill("0.5");
    await page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-72-api-editor.png`, fullPage: true });
    await page.getByRole("button", { name: "Save and turn it on" }).click();
    await expect(page.getByTestId("home-api-block")).toContainText("On");
    await expect(page.getByTestId("home-api-block")).toContainText("RUSD");
    await page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-73-api-home.png`, fullPage: true });
    // The creator's pocket is open (the phone is here), so quotes are for her RUSD channel.
    await serve(page);
    const [before] = await snapshot([creator]);

    const quote = await page.context().request.get(address);
    expect(quote.status()).toBe(402);
    expect(quote.headers()["www-authenticate"]).toContain("Payment");
    const q = (await quote.json()) as Record<string, string>;
    expect(q.asset).toBe("RUSD");
    expect(q.price).toBe("0.5");
    expect(q.priceCkb, "a RUSD price must not be reported as CKB").toBeUndefined();
    expect(q.invoice).toBeTruthy();

    // The invoice itself asks for 0.5 RUSD of the RUSD token, not CKB.
    const parsed = (await rpc(AGENT, "parse_invoice", [{ invoice: q.invoice }])) as { invoice: { amount: string; data: { payment_hash: string; attrs: Array<Record<string, unknown>> } } };
    const rusd = JSON.parse(env.RUSD_TYPE_SCRIPT!) as { code_hash: string; hash_type: string; args: string };
    const udt = parsed.invoice.data.attrs.find((a) => Object.keys(a).some((k) => /udt/i.test(k)));
    expect(udt, `the invoice names a token: ${JSON.stringify(parsed)}`).toBeDefined();
    expect(JSON.stringify(udt)).toContain(rusd.args.slice(2));
    // The invoice asks for the creator's side, 0.5 RUSD less 1%; the hub's 1% routing fee on top makes the payer's total the quoted price.
    expect(BigInt(parsed.invoice.amount)).toBe(49_500_000n);
    expect(parsed.invoice.data.payment_hash).toBe(q.paymentHash);

    const db = new pg.Client({ connectionString: env.DATABASE_URL });
    await db.connect();
    const row = (await db.query("select asset_id, asset_amount, status, purpose from payment_requests where payment_hash = $1", [q.paymentHash])).rows[0] as { asset_id: string; asset_amount: string; status: string; purpose: string };
    expect(row).toMatchObject({ asset_id: "rusd", purpose: "api_call", status: "open" });
    expect(BigInt(row.asset_amount)).toBe(49_500_000n);

    // The outside node has no RUSD channel to the hub, so it cannot pay: the payment fails and buys nothing.
    const agentChannels = (await rpc(AGENT, "list_channels", [{}])) as { channels: Array<{ funding_udt_type_script: unknown }> };
    expect(agentChannels.channels.some((c) => c.funding_udt_type_script !== null), "the dev outside node holds no token channel").toBe(false);
    const attempt = await rpc(AGENT, "send_payment", [{ invoice: q.invoice }]).then(() => "sent", (e: Error) => e.message);
    if (attempt === "sent") {
      let status = "";
      for (let i = 0; i < 40 && status !== "Failed"; i++) {
        status = ((await rpc(AGENT, "get_payment", [{ payment_hash: q.paymentHash }]).catch(() => null)) as { status?: string } | null)?.status ?? "";
        if (status === "Success") break;
        await new Promise((r) => setTimeout(r, 1000));
      }
      expect(status).toBe("Failed");
    }
    // Nothing moved: the quote is still open, the proof path gives nothing, the creator holds the same.
    const unpaid = (await db.query("select status, consumed_at from payment_requests where payment_hash = $1", [q.paymentHash])).rows[0] as { status: string; consumed_at: Date | null };
    expect(unpaid.status).toBe("open");
    expect(unpaid.consumed_at).toBeNull();
    expect((await page.context().request.get(address, { headers: { authorization: `Payment 0x${"22".repeat(32)}` } })).status()).toBe(401);
    const [after] = await snapshot([creator]);
    expect(after).toEqual(before);
    await db.end();
    await stop();
    expect(errors).toEqual([]);
  });

  test("with the phone away and only the CKB helper on, a RUSD quote is refused before anything is asked", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(900_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rah", errors);
    const page = creator.page;
    await page.goto("/home/add");
    await page.getByRole("button", { name: /^Access for apps/ }).click();
    await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/);
    const address = new URL((await page.getByTestId("api-address").textContent())!).pathname;
    await page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await page.getByLabel("Price per request (RUSD)").fill("0.5");
    await page.getByRole("button", { name: "Save and turn it on" }).click();
    await expect(page.getByTestId("home-api-block")).toContainText("On");

    // The phone is away; the always-on helper comes on (it holds CKB only).
    await page.waitForTimeout(27_000);
    await page.goto("/helper");
    await page.getByRole("button", { name: /Set up .*helper here/ }).click();
    await expect(page.getByTestId("helper-on").or(page.locator(".alert"))).toBeVisible({ timeout: 240_000 });
    await expect(page.locator(".alert")).toHaveCount(0);
    await expect(page.getByTestId("helper-balance")).not.toHaveText("…", { timeout: 60_000 });
    const helperChannel = (await page.getByTestId("helper-balance").getAttribute("data-channel-id"))!;
    const helperBefore = await balanceOf(helperChannel);

    const quote = await page.request.get(address);
    await page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-74-api-helper.png`, fullPage: true });
    expect(quote.status()).toBe(409);
    const body = (await quote.json()) as { error: string; invoice?: string };
    expect(body.error).toContain("RUSD");
    expect(body.error).toContain("Nothing was taken");
    expect(body.invoice).toBeUndefined();
    expect(await balanceOf(helperChannel)).toBe(helperBefore);
    await stop();
    expect(errors).toEqual([]);
  });
});
