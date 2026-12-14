import { expect, test } from "@playwright/test";
import pg from "pg";
import { env, hubChannel, person, rpc, startMining, onTestnet } from "./helpers";

/**
 * A Fiber node outside Tsunagu, standing in for an app or AI agent, with a channel to the hub: dev
 * node 3 on the dev chain, or the testnet agent node (testnet/wsl/agent_node.sh) at AGENT_RPC_URL.
 */
const AGENT = process.env.AGENT_RPC_URL ?? "http://127.0.0.1:21716";

/** The outside node's CKB on its channels (what it holds to pay with). */
async function agentCkb(): Promise<bigint> {
  const { channels } = (await rpc(AGENT, "list_channels", [{}])) as { channels: Array<{ local_balance: string; funding_udt_type_script: unknown; state: { state_name: string } }> };
  return channels.filter((c) => !c.funding_udt_type_script && c.state.state_name === "ChannelReady").reduce((n, c) => n + BigInt(c.local_balance), 0n);
}

async function agentPay(invoice: string, paymentHash: string, fee?: { maxFeeAmount: string; maxFeeRate: string }): Promise<string> {
  // Pay with a long expiry, as plain Fiber nodes may (8 to 12.5 days observed): the helper once
  // refused these as outside its expiry bounds, so the test pins the long case on every run.
  await rpc(AGENT, "send_payment", [{ invoice, tlc_expiry_limit: `0x${(13 * 86_400_000).toString(16)}`, ...(fee ? { max_fee_amount: fee.maxFeeAmount, max_fee_rate: fee.maxFeeRate } : {}) }]);
  for (let i = 0; i < 60; i++) {
    const p = (await rpc(AGENT, "get_payment", [{ payment_hash: paymentHash }]).catch(() => null)) as { status?: string; payment_preimage?: string } | null;
    if (p?.status === "Success" && p.payment_preimage) return p.payment_preimage;
    if (p?.status === "Failed") throw new Error("agent payment failed");
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("agent payment did not finish");
}

/**
 * The helper and access for apps: with the creator's phone away, her always-on helper receives; an
 * app pays one request from its own Fiber node and gets the data with the payment's secret; the
 * secret buys exactly one call; with no helper on, apps are told to try later.
 */
test("an app pays per request over HTTP 402 and the creator's helper receives it", async ({ browser }, info) => {
  test.skip(onTestnet && !process.env.AGENT_RPC_URL, "Testnet needs an outside Fiber node with a channel to the hub: set AGENT_RPC_URL");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(onTestnet ? 1_800_000 : 600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  const page = creator.page;

  // Access for apps with nothing to read can't be turned on, and nobody can be charged for it (QA area E, finding 4).
  await page.goto("/home/add");
  await page.getByRole("button", { name: /^Access for apps/ }).click();
  await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/);
  const editor = page.url();
  const address = new URL((await page.getByTestId("api-address").textContent())!).pathname;
  await expect(page.getByTestId("api-nothing")).toContainText("nothing for apps to read");
  await expect(page.getByRole("button", { name: "Save and turn it on" })).toBeDisabled();
  // The server refuses it too, for a client that skips the screen.
  const blockId = editor.split("/").pop()!;
  const refused = await page.request.patch(`/api/blocks/${blockId}`, { data: { status: "live" } });
  expect(refused.status()).toBe(400);
  expect(((await refused.json()) as { error: string }).error).toContain("nothing for apps to read");
  await page.screenshot({ path: `e2e-shots/${info.project.name}-55a-api-nothing-to-read.png`, fullPage: true });
  expect((await page.request.get(address)).status(), "access that is off sells nothing").toBe(404);

  // Something to sell, and access for apps at 0.1 CKB a request (catalogue and stock).
  await page.goto("/home/add");
  await page.getByRole("button", { name: /^Shop item/ }).click();
  await page.getByLabel("Item name").fill("Winter sticker pack");
  await page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(page.getByTestId("home-shop-block")).toBeVisible({ timeout: 60_000 });
  await page.goto(editor);
  await page.getByRole("button", { name: "Save and turn it on" }).click();
  await expect(page.getByTestId("home-api-block")).toContainText("On");

  // Phone away and no helper: apps are told to try later instead of paying into the void.
  await page.waitForTimeout(27_000);
  const offline = await page.request.get(address);
  expect(offline.status()).toBe(503);

  // The helper comes on (an always-on computer; here, this browser after the phone's pocket closed).
  await page.goto("/helper");
  if (onTestnet) {
    await page.getByRole("button", { name: "Use a QA test wallet (testnet)" }).click();
    await expect(page.getByTestId("wallet-connected")).toBeVisible({ timeout: 120_000 });
  }
  await page.getByRole("button", { name: "Set up on this computer" }).click();
  if (onTestnet) await page.getByRole("button", { name: "Approve in the test wallet" }).click({ timeout: 600_000 });
  await expect(page.getByTestId("helper-on").or(page.locator(".alert"))).toBeVisible({ timeout: onTestnet ? 900_000 : 240_000 });
  await expect(page.locator(".alert")).toHaveCount(0);
  await expect(page.getByTestId("helper-balance")).not.toHaveText("…", { timeout: 60_000 });
  const helperChannel = (await page.getByTestId("helper-balance").getAttribute("data-channel-id"))!;
  const helperBefore = BigInt((await hubChannel(helperChannel))!.remote_balance);

  // The app's first call: 402 with an invoice for one request.
  const quote = await page.request.get(address);
  expect(quote.status()).toBe(402);
  expect(quote.headers()["www-authenticate"]).toContain("Payment");
  const q = (await quote.json()) as { invoice: string; paymentHash: string; priceCkb: string; maxFeeAmount: string; maxFeeRate: string; returns: { description: string; counts: { items: number } } };
  expect(q.priceCkb).toBe("0.1");
  // The unpaid quote says what paying buys.
  expect(q.returns.counts.items).toBe(1);
  expect(q.returns.description).toContain("1 shop item");
  // The request is routed to the helper pocket, not the away phone.
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const routed = (await db.query("select p.role from payment_requests r join pockets p on p.id = r.payee_pocket_id where r.payment_hash = $1", [q.paymentHash])).rows as Array<{ role: string }>;
  await db.end();
  expect(routed[0]?.role).toBe("helper");

  expect(q.maxFeeAmount, "the quote names the fee budget (1% of 0.1 CKB)").toBe(`0x${(100_000n).toString(16)}`);
  const agentBefore = await agentCkb();
  const preimage = await agentPay(q.invoice, q.paymentHash, q);
  const paid = await page.request.get(address, { headers: { authorization: `Payment ${preimage}` } });
  expect(paid.status()).toBe(200);
  const data = (await paid.json()) as { creator: string; items: Array<{ title: string; left: number | null; priceCkb: string }> };
  expect(data.creator).toBe(`tsunagu/${creator.handle}`);
  expect(data.items[0]).toMatchObject({ title: "Winter sticker pack", left: 10, priceCkb: "10" });
  // The same secret buys exactly one call; a made-up one buys none.
  expect((await page.request.get(address, { headers: { authorization: `Payment ${preimage}` } })).status()).toBe(409);
  expect((await page.request.get(address, { headers: { authorization: `Payment 0x${"11".repeat(32)}` } })).status()).toBe(401);
  // One client can hold only a few unpaid quotes at once (asked for together, counted under a lock).
  const asks = await Promise.all([1, 2, 3, 4].map(() => page.request.get(address)));
  expect(asks.map((r) => r.status()).sort()).toEqual([402, 402, 402, 429]);
  expect(((await asks.find((r) => r.status() === 429)!.json()) as { error: string }).error).toContain("You have 3 unpaid requests open");
  // The helper's pocket received the request's 0.1 CKB less the 1% fee, exactly.
  await expect.poll(async () => BigInt((await hubChannel(helperChannel))!.remote_balance) - helperBefore, { timeout: 60_000 }).toBe(9_900_000n);
  await expect(page.getByTestId("helper-received")).toHaveText("0.099 CKB", { timeout: 30_000 });
  // The app paid at most the quoted 0.1 CKB: the creator's 0.099 plus Tsunagu's 1% of it.
  expect(agentBefore - (await agentCkb())).toBe(9_900_000n + 99_000n);
  // The receipt names the fee as the cap it is: the app's node chose the routing fee (QA area E, finding 7).
  const rdb = new pg.Client({ connectionString: env.DATABASE_URL });
  await rdb.connect();
  const slug = (await rdb.query<{ slug: string }>("select r.public_slug as slug from receipts r join payment_requests p on p.id = r.payment_request_id where p.payment_hash = $1", [q.paymentHash])).rows[0]!.slug;
  await rdb.end();
  const receiptPage = await page.context().newPage();
  await receiptPage.goto(`/r/${slug}`);
  await expect(receiptPage.getByTestId("receipt-app-fee")).toContainText("never more than 0.001 CKB");
  await expect(receiptPage.locator(".ticket-row").filter({ hasText: /^Paid(?! request)/ })).toContainText("At most 0.1 CKB");
  await receiptPage.screenshot({ path: `e2e-shots/${info.project.name}-55b-api-receipt.png`, fullPage: true });
  await receiptPage.close();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-55-helper-on.png`, fullPage: true });

  // Settings tells the truth about the helper (QA area A, finding 7: "On" with no helper page open).
  const settings = await page.context().newPage();
  await settings.goto("/home/settings/devices");
  await expect(settings.getByTestId("helper-status")).toHaveText("On");

  // The helper's money goes out to the creator's own wallet, on chain.
  await page.goto("/pocket/out?from=helper");
  await expect.poll(async () => { await settings.reload(); return settings.getByTestId("helper-status").textContent(); }, { timeout: 15_000 }).toBe("Set up, not running now");
  await expect(settings.getByTestId("helper-off-hint")).toBeVisible();
  await settings.screenshot({ path: `e2e-shots/${info.project.name}-56-devices-helper-off.png`, fullPage: true });
  await settings.close();
  await page.getByRole("button", { name: "Check my pocket" }).click();
  await expect(page.getByTestId("takeout-amount")).toContainText("CKB", { timeout: 60_000 });
  if (onTestnet) {
    // Testnet: the money goes back to the QA wallet that funded the helper; the hub records the close.
    await page.getByRole("button", { name: /^Take out .* and close my pocket$/ }).click();
    await expect(page.getByTestId("takeout-done")).toBeVisible({ timeout: 900_000 });
    const all = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as { channels: Array<{ channel_id: string; state: { state_name: string } }> };
    expect(all.channels.find((c) => c.channel_id === helperChannel)?.state.state_name).toMatch(/Closed|ShuttingDown/);
    await stop();
    expect(errors).toEqual([]);
    return;
  }
  const { walletLockScript } = (await (await page.request.get("/api/dev/funding")).json()) as { walletLockScript: unknown };
  const atWallet = async () => BigInt(((await rpc(env.CKB_RPC_URL!, "get_cells_capacity", [{ script: walletLockScript, script_type: "lock" }])) as { capacity: string }).capacity);
  const walletBefore = await atWallet();
  await page.getByRole("button", { name: /^Take out .* and close my pocket$/ }).click();
  await expect(page.getByTestId("takeout-done")).toBeVisible({ timeout: 320_000 });
  // At least the 0.099 CKB the helper received arrives, with the rest of its funds.
  await expect.poll(async () => (await atWallet()) - walletBefore, { timeout: 120_000 }).toBeGreaterThan(9_900_000n);
  await stop();
  expect(errors).toEqual([]);
});
