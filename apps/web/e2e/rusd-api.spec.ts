import { expect, test } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, rpc, startMining } from "./helpers";
import { balanceOf, rusdPerson, serve, snapshot } from "./rusd-helpers";

/** The outside Fiber node that stands in for an app on the dev chain (dev node 3). */
const AGENT = process.env.AGENT_RPC_URL ?? "http://127.0.0.1:21716";

/**
 * Access for apps priced in RUSD. The quote, the invoice it carries and the single-use proof are
 * checked here, and the outside dev node (node 3, with a RUSD channel to the hub) pays one call and
 * gets exactly one answer. When the phone is away and only the CKB-only helper is on, a RUSD quote
 * is refused before any money is asked for.
 */
test.describe("RUSD access for apps (dev chain)", () => {
  test.skip(onTestnet, "Dev chain only: testnet RUSD is not available yet (faucet)");

  test("an app is quoted in RUSD, pays from its own node, and gets one answer per payment", async ({ browser }, info) => {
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

    // An unpaid quote buys nothing.
    expect((await page.context().request.get(address, { headers: { authorization: `Payment 0x${"22".repeat(32)}` } })).status()).toBe(401);

    // The outside node pays the RUSD invoice from its own RUSD channel to the hub.
    const agentChannels = (await rpc(AGENT, "list_channels", [{}])) as { channels: Array<{ channel_id: string; funding_udt_type_script: { args: string } | null; local_balance: string; state: { state_name: string } }> };
    const agentToken = agentChannels.channels.find((c) => c.funding_udt_type_script?.args === rusd.args && c.state.state_name === "ChannelReady");
    expect(agentToken, "the dev outside node holds a ready RUSD channel to the hub (opened 6 Dec, QA-HANDOFF §17)").toBeDefined();
    const agentBefore = BigInt(agentToken!.local_balance);
    expect(q.maxFeeAmount, "the quote names the fee budget").toBe(`0x${(500_000n).toString(16)}`);
    await rpc(AGENT, "send_payment", [{ invoice: q.invoice, max_fee_amount: q.maxFeeAmount, max_fee_rate: q.maxFeeRate }]);
    let preimage = "";
    for (let i = 0; i < 60 && !preimage; i++) {
      const p = (await rpc(AGENT, "get_payment", [{ payment_hash: q.paymentHash }]).catch(() => null)) as { status?: string; payment_preimage?: string } | null;
      if (p?.status === "Failed") throw new Error("the RUSD payment failed");
      if (p?.status === "Success" && p.payment_preimage) preimage = p.payment_preimage;
      else await new Promise((r) => setTimeout(r, 1000));
    }
    expect(preimage, "the RUSD payment finished").not.toBe("");
    const paid = await page.context().request.get(address, { headers: { authorization: `Payment ${preimage}` } });
    expect(paid.status()).toBe(200);
    expect(((await paid.json()) as { items: Array<{ title: string }> }).items[0]?.title).toBe("Winter sticker pack");
    // One call per payment; a made-up secret buys none.
    expect((await page.context().request.get(address, { headers: { authorization: `Payment ${preimage}` } })).status()).toBe(409);
    // Source of truth: the creator's RUSD channel gained the price less 1%; the app's RUSD went down
    // by the price (plus any routing fee the hub charges an outside node), and no CKB moved.
    await expect.poll(async () => (await snapshot([creator]))[0]!.rusd - before!.rusd, { timeout: 90_000 }).toBe(49_500_000n);
    expect((await snapshot([creator]))[0]!.ckb).toBe(before!.ckb);
    const agentAfter = BigInt(((await rpc(AGENT, "list_channels", [{}])) as typeof agentChannels).channels.find((c) => c.channel_id === agentToken!.channel_id)!.local_balance);
    expect(agentBefore - agentAfter, "the app paid the creator's share plus 1% of it, under the quoted 0.5").toBe(49_500_000n + 495_000n);
    const row2 = (await db.query("select status, consumed_at from payment_requests where payment_hash = $1", [q.paymentHash])).rows[0] as { status: string; consumed_at: Date | null };
    expect(row2.status).toBe("paid");
    expect(row2.consumed_at).not.toBeNull();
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
    // Something for apps to read: access with nothing to read can't be turned on (QA area E, finding 4).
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
    await page.getByRole("button", { name: "Save and turn it on" }).click();
    await expect(page.getByTestId("home-api-block")).toContainText("On");

    // The phone is away; the always-on helper comes on (it holds CKB only).
    await page.waitForTimeout(27_000);
    await page.goto("/helper");
    await page.getByRole("button", { name: "Set up on this computer" }).click();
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
