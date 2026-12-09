import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import pg from "pg";
import { addTipJar, env, hubChannel, onTestnet, person, rpc, startMining } from "./helpers";

/**
 * Pay with Bitcoin Lightning (PLAN 10.1), end to end on the dev chain: a fan with only a Lightning
 * wallet (the CCH spike's regtest LND "fan") pays a creator's hosted pocket through Fiber's
 * Cross-Chain Hub (the spike's Fiber node "ingrid", in front of the dev hub), with no account.
 *
 * Needs the spike's nodes running (research/cch-spike, gate-a) and the app started with
 * WBTC_TYPE_SCRIPT, HUB_POCKET_WBTC_CONTRIBUTION, CCH_RPC_URL, CCH_MIN_INVOICE_EXPIRY_S and a short
 * LIGHTNING_TTL_S (300 s here, so the expiry refund is seen within minutes).
 *
 * Truth is read on both sides every time: the fan's LND, the CCH's hold invoice, the hub's record
 * of the creator's wBTC channel, and the payment request in the database.
 */

const PAYER = `/mnt/${resolve("e2e/lightning-payer.sh").replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_m, d: string) => d.toLowerCase())}`;
const wallet = (...args: string[]) => JSON.parse(execFileSync("wsl", ["-d", "Ubuntu-22.04", "--", "bash", PAYER, ...args], { encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" } }).trim().split("\n").pop() ?? "null") as Record<string, unknown> & { status?: string };
/** Start paying in the fan's wallet; resolves with the wallet's own outcome once it finishes. */
function payInWallet(bolt11: string): Promise<{ status?: string }> {
  return new Promise((res) => {
    const p = spawn("wsl", ["-d", "Ubuntu-22.04", "--", "bash", PAYER, "pay", bolt11], { env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
    let out = "";
    p.stdout.on("data", (d: Buffer) => { out += d.toString(); });
    p.on("close", () => { try { res(JSON.parse(out.trim().split("\n").pop() ?? "{}")); } catch { res({ status: "unreadable" }); } });
  });
}
const fanSats = () => BigInt(wallet("balance").local as number);

const TTL_S = Number(env.LIGHTNING_TTL_S ?? "300");

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
  await expect(page.getByTestId("wbtc-balance")).toBeVisible({ timeout: 120_000 });
}

/** A stranger's page, no account, with console errors collected. */
async function stranger(browser: Browser, info: TestInfo, errors: string[], label: string, viewport?: { width: number; height: number }): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ ...info.project.use, ...(viewport ? { viewport, isMobile: false, hasTouch: false, deviceScaleFactor: 1 } : {}) });
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${label}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
  return { context, page };
}

/** Open the treat sheet with Lightning chosen and wait for the invoice; returns what the page shows. */
async function lightningTreat(page: Page, handle: string) {
  await page.goto(`/${handle}/treat?pay=lightning`);
  await page.getByTestId("pay-lightning").click();
  await expect(page.getByTestId("ln-awaiting")).toBeVisible({ timeout: 60_000 });
  const bolt11 = (await page.getByTestId("ln-invoice").textContent())!.trim();
  expect(bolt11).toMatch(/^lnbcrt\d+[munp]?1[02-9ac-hj-np-z]+$/);
  const total = BigInt(/^([\d,]+) sats?/.exec((await page.getByTestId("ln-total").textContent())!)![1]!.replace(/,/g, ""));
  return { bolt11, total };
}

test("a fan pays with Lightning, with no account: awake, asleep, and refunded at the expiry when the creator never comes", async ({ browser }, info) => {
  test.skip(onTestnet, "dev chain only: it drives the spike's regtest Lightning nodes");
  test.skip(info.project.name !== "phone", "one run per suite (desktop shots are taken inside)");
  test.setTimeout(3_000_000);
  const errors: string[] = [];
  const stop = startMining();
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const request = async (hash: string) => (await db.query("select status, asset_id, asset_amount::text as amount, payer_user_id, hash_algorithm from payment_requests where payment_hash = $1", [hash])).rows[0] as { status: string; asset_id: string; amount: string; payer_user_id: string | null; hash_algorithm: string } | undefined;
  const hashOf = async (bolt11: string) => `0x${(await db.query("select r.payment_hash from lightning_orders l join payment_requests r on r.id = l.payment_request_id where l.bolt11 = $1", [bolt11])).rows[0]?.payment_hash.slice(2) ?? ""}`;

  // One address holds at most 3 unpaid Lightning checkouts, and every run's pages share localhost:
  // an earlier run's unpaid ones must have expired first (they last LIGHTNING_TTL_S).
  await expect.poll(async () => Number((await db.query("select count(*) from lightning_orders l join payment_requests r on r.id = l.payment_request_id where r.status = 'open' and r.expires_at > now() and l.fan_paid_at is null")).rows[0].count),
    { timeout: (TTL_S + 60) * 1000, intervals: [5000] }).toBe(0);

  // ---- The creator: a pocket, a tip jar, and Lightning turned on (her wBTC channel). ----
  const creator = await person(await browser.newContext(info.project.use), "ln", errors);
  await addTipJar(creator.page);
  await expect(creator.page.getByTestId("btc-panel")).toBeVisible({ timeout: 180_000 });
  await expect(creator.page.getByTestId("wbtc-ckb-note")).toContainText("1,000 sats");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-01-turn-on.png`, fullPage: true });
  await creator.page.getByTestId("turn-on-lightning").click();
  await expect(creator.page.getByTestId("wbtc-balance")).toHaveAttribute("data-sats", "1000", { timeout: 300_000 });
  const wbtcChannel = (await creator.page.getByTestId("wbtc-balance").getAttribute("data-channel-id"))!;
  await expect(creator.page.getByTestId("wbtc-room")).toHaveText("200,000,000 sats", { timeout: 30_000 });
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-02-pocket-wbtc.png`, fullPage: true });
  const pocketSats = async () => BigInt((await hubChannel(wbtcChannel))!.remote_balance);
  // The pocket keeps sha256 hashes for Lightning checkouts while it holds wBTC.
  await expect.poll(async () => Number((await db.query("select count(*) from hash_pool h join users u on u.id = h.user_id where u.handle = $1 and h.hash_algorithm = 'sha256' and h.used_by_request_id is null", [creator.handle])).rows[0].count), { timeout: 60_000 }).toBeGreaterThanOrEqual(10);

  // ---- The guided start's link (?pay=lightning) puts Lightning first, for a visitor with no pocket. ----
  const fan = await stranger(browser, info, errors, "fan");
  await fan.page.goto(`/${creator.handle}/treat?pay=lightning`);
  await expect(fan.page.getByTestId("pay-lightning")).toBeVisible();
  await expect(fan.page.getByRole("link", { name: "Get a pocket to send a treat" })).toHaveCount(0);
  await expect(fan.page.getByTestId("pay-from-pocket")).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-03-treat-lightning-first.png`, fullPage: true });
  await fan.page.getByTestId("pay-from-pocket").click();
  await expect(fan.page.getByRole("link", { name: "get a pocket" })).toBeVisible();

  // ---- Careless calls are refused before anything is made. ----
  const post = (body: unknown) => fan.page.request.post("/api/lightning", { data: body, headers: { origin: new URL(fan.page.url()).origin } });
  expect((await post({})).status()).toBe(400);
  expect((await post({ kind: "order" })).status()).toBe(400);
  expect((await (await post({ kind: "order" })).json()).error).toMatch(/Group orders, goals and questions are paid in CKB or RUSD/);
  expect((await post({ kind: "tip", handle: "nobody_here_x", blockId: "00000000-0000-0000-0000-000000000000", price: "500000000" })).status()).toBe(404);
  const blockId = (await db.query("select b.id from blocks b join users u on u.id = b.user_id where u.handle = $1 and b.type = 'tip'", [creator.handle])).rows[0].id as string;
  const wrongPrice = await post({ kind: "tip", handle: creator.handle, blockId, price: "123" });
  expect(wrongPrice.status()).toBe(400);
  expect((await wrongPrice.json()).error).toMatch(/This tip jar takes|Treats are between/);
  expect((await fan.page.request.get(`/api/lightning/00000000-0000-0000-0000-000000000000`, { headers: { "x-lightning-key": "x".repeat(32) } })).status()).toBe(404);
  expect(Number((await db.query("select count(*) from lightning_orders l join payment_requests r on r.id = l.payment_request_id join users u on u.id = r.payee_user_id where u.handle = $1", [creator.handle])).rows[0].count)).toBe(0);

  // ---- 1. Awake: her pocket is open. ----
  await serve(creator.page);
  const before1 = { pocket: await pocketSats(), fan: fanSats() };
  const one = await lightningTreat(fan.page, creator.handle);
  await expect(fan.page.getByTestId("ln-qr").locator("svg")).toBeVisible();
  await expect(fan.page.getByTestId("ln-fee")).toContainText("sats");
  await expect(fan.page.getByTestId("ln-countdown")).toContainText(/Pay within \d+:\d\d/);
  await expect(fan.page.getByTestId("ln-away")).toHaveCount(0);
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-04-awaiting-390.png`, fullPage: true });
  const hash1 = await hashOf(one.bolt11);
  const r1 = await request(hash1);
  expect(r1).toMatchObject({ status: "open", asset_id: "wbtc", payer_user_id: null, hash_algorithm: "sha256" });
  // The same checkout at desktop width.
  const desk = await stranger(browser, info, errors, "desktop", { width: 1440, height: 900 });
  await desk.page.goto(`/${creator.handle}/treat`);
  await desk.page.getByTestId("pay-lightning").click();
  await expect(desk.page.getByTestId("ln-awaiting")).toBeVisible({ timeout: 60_000 });
  await desk.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-05-awaiting-1440.png`, fullPage: true });
  await desk.context.close();

  const paid1 = await payInWallet(one.bolt11);
  expect(paid1.status).toBe("SUCCEEDED");
  await expect(fan.page.getByTestId("ln-paid")).toBeVisible({ timeout: 90_000 });
  await expect(fan.page.getByTestId("ln-hash")).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-06-paid-390.png`, fullPage: true });
  const creatorSats = BigInt(r1!.amount);
  await expect.poll(pocketSats, { timeout: 60_000 }).toBe(before1.pocket + creatorSats);
  expect(before1.fan - fanSats()).toBe(one.total);
  expect((await request(hash1))!.status).toBe("paid");
  expect(wallet("hold", hash1).state).toBe("SETTLED");
  // The receipt names the sats, the bridge fee and the payment hash.
  await fan.page.getByTestId("ln-receipt").click();
  await expect(fan.page.getByTestId("receipt-amount")).toHaveText(`${creatorSats.toLocaleString("en-US")} sats`);
  await expect(fan.page.getByTestId("receipt-hash")).toHaveText(hash1);
  await expect(fan.page.locator(".ticket-row", { hasText: "Lightning bridge fee" })).toContainText("sats");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-07-receipt.png`, fullPage: true });

  // Careless: the same invoice paid again, and a fixed invoice paid with another amount, take nothing.
  const fanBeforeAgain = fanSats();
  expect((await payInWallet(one.bolt11)).status).not.toBe("SUCCEEDED");
  const two = await lightningTreat(fan.page, creator.handle);
  expect(wallet("payamt", two.bolt11, String(two.total + 7n)).status).not.toBe("SUCCEEDED");
  expect(fanSats()).toBe(fanBeforeAgain);
  expect((await pocketSats())).toBe(before1.pocket + creatorSats);

  // ---- 2. Asleep: she leaves; the fan pays; it completes when she is back. ----
  await creator.page.goto("/home");
  await expect.poll(async () => (await db.query("select p.last_seen_at from pockets p join users u on u.id = p.user_id where u.handle = $1 and p.role = 'main' and p.status = 'active'", [creator.handle])).rows[0]?.last_seen_at === null
    || Date.now() - new Date((await db.query("select p.last_seen_at from pockets p join users u on u.id = p.user_id where u.handle = $1 and p.role = 'main' and p.status = 'active'", [creator.handle])).rows[0].last_seen_at).getTime() > 26_000, { timeout: 60_000 }).toBe(true);
  const before2 = await pocketSats();
  const three = await lightningTreat(fan.page, creator.handle);
  await expect(fan.page.getByTestId("ln-away")).toBeVisible({ timeout: 30_000 });
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-08-awaiting-away.png`, fullPage: true });
  const hash3 = await hashOf(three.bolt11);
  const paying3 = payInWallet(three.bolt11);
  await expect(fan.page.getByTestId("ln-waiting")).toBeVisible({ timeout: 120_000 });
  await expect(fan.page.getByTestId("ln-waiting")).toContainText(`Waiting for ${creator.handle} to come back`);
  await expect(fan.page.getByTestId("ln-waiting").locator("time")).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-09-waiting.png`, fullPage: true });
  expect(wallet("hold", hash3).state).toBe("ACCEPTED");
  expect(await pocketSats()).toBe(before2);
  await serve(creator.page);
  expect((await paying3).status).toBe("SUCCEEDED");
  await expect(fan.page.getByTestId("ln-paid")).toBeVisible({ timeout: 120_000 });
  await expect.poll(pocketSats, { timeout: 60_000 }).toBe(before2 + BigInt((await request(hash3))!.amount));
  expect((await request(hash3))!.status).toBe("paid");

  // ---- 3. She never comes back: the fan's payment is refunded at the expiry, in full. Meanwhile a
  //      second checkout nobody pays expires, and paying it afterwards is refused. ----
  await creator.page.goto("/home");
  await creator.page.waitForTimeout(27_000);
  const before3 = { pocket: await pocketSats(), fan: fanSats() };
  // A second fan starts a checkout and never pays it: it expires with the refund below.
  const late = await stranger(browser, info, errors, "late");
  const five = await lightningTreat(late.page, creator.handle);
  const four = await lightningTreat(fan.page, creator.handle);
  const hash4 = await hashOf(four.bolt11);
  const paying4 = payInWallet(four.bolt11);
  await expect(fan.page.getByTestId("ln-waiting")).toBeVisible({ timeout: 120_000 });
  // While a payment waits for an away creator, no new invoice is made for her: making one would wake
  // her runtime and the hub would hand the waiting payment to it, stranding it for hours (ADR-50).
  // (The same address also holds 3 unpaid checkouts by now; either refusal makes nothing.)
  const moreErrors: string[] = [];
  const more = await stranger(browser, info, moreErrors, "more");
  await more.page.goto(`/${creator.handle}/treat?pay=lightning`);
  await more.page.getByTestId("pay-lightning").click();
  await expect(more.page.getByTestId("ln-error")).toContainText(/a payment is already waiting for them to come back|3 Lightning payments waiting to be paid already/, { timeout: 60_000 });
  const ordersNow = Number((await db.query("select count(*) from lightning_orders l join payment_requests r on r.id = l.payment_request_id join users u on u.id = r.payee_user_id where u.handle = $1", [creator.handle])).rows[0].count);
  await more.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-10a-client-limit.png`, fullPage: true });
  await more.context.close();
  // The refusal is an HTTP 409 or 429 the browser logs as a failed load: expected there, and only there.
  expect(moreErrors.filter((e) => !/status of (409|429)/.test(e))).toEqual([]);
  expect(Number((await db.query("select count(*) from lightning_orders l join payment_requests r on r.id = l.payment_request_id join users u on u.id = r.payee_user_id where u.handle = $1", [creator.handle])).rows[0].count)).toBe(ordersNow);
  // The waiting payment stayed held at the hub for her (never handed to a runtime with no page to sign).
  expect((await rpc(env.HUB_RPC_URL!, "lsp_get_payment_delivery", [{ payment_hash: hash4 }], env.LSP_OPERATOR_TOKEN) as { status: string }).status).toBe("deferred");
  const outcome4 = await paying4; // returns when LND gives up: at the hold's cancellation
  expect(outcome4.status).not.toBe("SUCCEEDED");
  await expect(fan.page.getByTestId("ln-refunded")).toBeVisible({ timeout: (TTL_S + 180) * 1000 });
  await expect(fan.page.getByTestId("ln-refunded")).toContainText("Nothing was taken");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-10-refunded.png`, fullPage: true });
  expect(fanSats()).toBe(before3.fan);
  expect(wallet("hold", hash4).state).toBe("CANCELED");
  expect(await pocketSats()).toBe(before3.pocket);
  expect(["refunded", "failed"]).toContain((await request(hash4))!.status);
  // The unpaid one expired; paying it afterwards is refused, with nothing taken.
  await expect(late.page.getByTestId("ln-expired")).toBeVisible({ timeout: (TTL_S + 120) * 1000 });
  await late.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-11-expired.png`, fullPage: true });
  const lateBefore = fanSats();
  expect((await payInWallet(five.bolt11)).status).not.toBe("SUCCEEDED");
  expect(fanSats()).toBe(lateBefore);
  await late.context.close();

  // ---- 4. The creator takes wBTC out to a Lightning wallet (send_btc). ----
  await serve(creator.page);
  const out = wallet("invoice", "50") as { payment_request: string; r_hash: string };
  const pocketBeforeOut = await pocketSats();
  await creator.page.getByTestId("ln-out").click();
  await creator.page.getByTestId("ln-out-invoice").fill(out.payment_request);
  await creator.page.getByTestId("ln-out-check").click();
  await expect(creator.page.getByTestId("ln-out-quote")).toContainText("50 sats");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-12-takeout-quote.png`, fullPage: true });
  await creator.page.getByTestId("ln-out-send").click();
  await expect(creator.page.getByTestId("ln-out-done")).toContainText("reached your Lightning wallet", { timeout: 120_000 });
  expect(wallet("lookup", out.r_hash).state).toBe("SETTLED");
  expect(await pocketSats()).toBeLessThan(pocketBeforeOut - 49n);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-13-takeout-done.png`, fullPage: true });

  // ---- Money: her earnings show the Lightning payments in sats. ----
  await creator.page.goto("/money");
  await expect(creator.page.locator("body")).toContainText("sats");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-ln-14-money.png`, fullPage: true });

  await fan.context.close();
  await db.end();
  await stop();
  expect(errors).toEqual([]);
});
