import { createHash } from "node:crypto";
import { ccc } from "@ckb-ccc/core";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import pg from "pg";
import { env, person, rpc, signUp, startMining } from "./helpers";

/**
 * Owned receipts (PLAN 10.4) on the dev chain: a fan buys an unlock, keeps its receipt on chain as
 * a Spore from their own wallet, opens it as the holder, gives it to a friend (another account and
 * browser), after which the old holder is refused and the new one admitted, and the friend melts it
 * and gets the CKB back. The chain's indexer is read as the truth at every step. Careless cases:
 * minting twice, a receipt whose payment isn't paid, someone else's receipt, a forged, replayed,
 * altered and expired holder challenge.
 */

const MARKER = "TSUNAGU-KEEPSAKE-PLAINTEXT";
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const CKB = 100_000_000n;
const SPORE_CODE_HASH = "0x685a60219309029d01310311dba953d67029170ca4848a4ff638e57002130a0d";
const SECP = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8";

async function query<T extends pg.QueryResultRow>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try { return (await db.query<T>(text, values)).rows; } finally { await db.end(); }
}

/** The live Spore with this id, read from the chain's indexer. */
async function liveSpore(sporeId: string): Promise<{ lockArgs: string; capacity: bigint; outPoint: string } | null> {
  const r = (await rpc(env.CKB_RPC_URL!, "get_cells", [{ script: { code_hash: SPORE_CODE_HASH, hash_type: "data1", args: sporeId }, script_type: "type" }, "asc", "0x5"])) as
    { objects: Array<{ output: { capacity: string; lock: { args: string } }; out_point: { tx_hash: string; index: string } }> };
  const c = r.objects[0];
  return c ? { lockArgs: c.output.lock.args, capacity: BigInt(c.output.capacity), outPoint: `${c.out_point.tx_hash}:${Number(c.out_point.index)}` } : null;
}
async function balance(args: string): Promise<bigint> {
  const r = (await rpc(env.CKB_RPC_URL!, "get_cells_capacity", [{ script: { code_hash: SECP, hash_type: "type", args }, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"], output_data_len_range: ["0x0", "0x1"] } }])) as { capacity: string } | null;
  return BigInt(r?.capacity ?? 0);
}
const devKey = async (request: APIRequestContext): Promise<string> => ((await (await request.get("/api/dev/keepsake-wallet")).json()) as { key: string }).key;
const argsOf = (key: string) => ccc.hashCkb(new ccc.SignerCkbPrivateKey(ccc.ClientPublicTestnet.open({ urls: ["http://127.0.0.1:1"] }).value, key).publicKey).slice(0, 42);
const signWith = (key: string, message: string) => new ccc.SignerCkbPrivateKey(ccc.ClientPublicTestnet.open({ urls: ["http://127.0.0.1:1"] }).value, key).signMessage(message);

async function shots(page: Page, name: string, project: string): Promise<void> {
  await page.screenshot({ path: `e2e-shots/${project}-keepsake-${name}-390.png`, fullPage: true });
  const size = page.viewportSize();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: `e2e-shots/${project}-keepsake-${name}-1440.png`, fullPage: true });
  if (size) await page.setViewportSize(size);
}

test("a paid unlock's receipt is kept on chain, opened by its holder, given away, and melted", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_500_000);
  const errors: string[] = [];
  const stop = startMining();
  const plain = Buffer.from(`${MARKER}\n${"keepsake notes\n".repeat(2000)}`);

  // A creator sells an unlock.
  const creator = await person(await browser.newContext(info.project.use), "ka", errors);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Unlock/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("File fans unlock").setInputFiles({ name: "keepsake-notes.txt", mimeType: "text/plain", buffer: plain });
  await creator.page.getByLabel("Title").fill("Studio notes");
  // A keepsake is offered only where its lock is no more than the price (ADR-174): ~303 CKB here.
  await creator.page.getByLabel("Price (CKB)").fill("320");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-unlock-block")).toContainText("Live", { timeout: 180_000 });
  // A small second unlock for the careless cases below: after the 320 CKB sale the creator's pocket can't
  // take another 320 CKB at once, and those cases only need an unpaid request of an unlock.
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Unlock/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("File fans unlock").setInputFiles({ name: "sketch.txt", mimeType: "text/plain", buffer: Buffer.from("a small sketch") });
  await creator.page.getByLabel("Title").fill("Small sketch");
  await creator.page.getByLabel("Price (CKB)").fill("3");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-unlock-block").filter({ hasText: "Small sketch" })).toContainText("Live", { timeout: 180_000 });
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });

  // A fan buys it with their pocket.
  const fan = await person(await browser.newContext(info.project.use), "kb", errors);
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("unlock-block").filter({ hasText: "Studio notes" }).click();
  await fan.page.getByRole("button", { name: "Unlock for 320 CKB" }).click();
  await expect(fan.page.getByTestId("unlock-opened").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  await fan.page.reload();
  await fan.page.getByTestId("unlock-receipt").click({ timeout: 120_000 });
  await expect(fan.page).toHaveURL(/\/r\/[A-Za-z0-9_-]+$/);
  const slug = new URL(fan.page.url()).pathname.split("/").pop()!;
  const card = fan.page.getByTestId("keepsake-card");
  await expect(card).toHaveAttribute("data-state", "offer");
  await expect(fan.page.getByTestId("keepsake-estimate")).toContainText("303 CKB");
  await shots(fan.page, "1-offer", info.project.name);

  // Careless: someone who didn't pay can't keep it, and a receipt row for an unpaid payment is refused.
  const stranger = await signUp(await browser.newContext(info.project.use), "kd", errors);
  const lock = { codeHash: SECP, hashType: "type", args: `0x${"00".repeat(20)}` };
  const notMine = await stranger.page.request.post(`/api/keepsakes/r/${slug}/prepare`, { data: { lock } });
  expect(notMine.status()).toBe(403);
  const [unlockBlock] = await query<{ id: string }>("select b.id from blocks b join users u on u.id = b.user_id where u.handle = $1 and b.type = 'unlock' and b.title = 'Small sketch'", [creator.handle]);
  const buy = await stranger.page.request.post(`/api/unlocks/${unlockBlock!.id}/buy`, { headers: { "idempotency-key": `ks-${Date.now()}` } });
  expect(buy.status(), await buy.text()).toBe(200);
  const unpaidId = ((await buy.json()) as { id: string }).id;
  const forgedSlug = `forged${Date.now().toString(36)}`;
  await query("insert into receipts (id, payment_request_id, public_slug, payer_label, payee_handle, summary) values (gen_random_uuid(), $1, $2, 'kd', $3, $4)",
    [unpaidId, forgedSlug, creator.handle, JSON.stringify({ amount: "300000000", fee: "3000000", paidAt: new Date().toISOString(), purpose: "unlock" })]);
  const unpaid = await stranger.page.request.post(`/api/keepsakes/r/${forgedSlug}/prepare`, { data: { lock } });
  expect(unpaid.status()).toBe(409);
  expect(((await unpaid.json()) as { error: string }).error).toMatch(/isn't paid/);
  await query("delete from receipts where public_slug = $1", [forgedSlug]);
  expect((await fan.page.request.post(`/api/keepsakes/r/${slug}/mint`, { data: { tx: {} } })).status()).toBe(409);

  // The fan keeps it on chain from their own wallet, seeing exactly what it locks first.
  await fan.page.getByTestId("keepsake-keep").click();
  await fan.page.getByRole("button", { name: "Use my test wallet (dev chain)" }).click();
  const locks = fan.page.getByTestId("keepsake-locks");
  await expect(locks).toBeVisible({ timeout: 300_000 });
  const shown = BigInt((await locks.getAttribute("data-shannons"))!);
  expect(shown).toBe(303n * CKB);
  const fanKey = await devKey(fan.page.request);
  const fanArgs = argsOf(fanKey);
  await expect(fan.page.getByTestId("keepsake-wallet-address")).toBeVisible();
  await shots(fan.page, "2-locks", info.project.name);
  const fanBefore = await balance(fanArgs);
  await fan.page.getByTestId("keepsake-sign").click();
  await expect(card).toHaveAttribute("data-state", /minting|live/, { timeout: 120_000 });
  await expect(fan.page.getByTestId("keepsake-status")).toHaveText("On chain", { timeout: 180_000 });
  const [row] = await query<{ id: string; spore_id: string; mint_tx_hash: string; capacity: string }>("select k.id, k.spore_id, k.mint_tx_hash, k.capacity from keepsakes k join receipts r on r.payment_request_id = k.payment_request_id where r.public_slug = $1", [slug]);
  const sporeId = row!.spore_id;
  // Chain truth: the Spore is live under the fan's own lock, locking exactly what was shown; the
  // fan paid that plus a fee under 0.0001 CKB, and the CKB is locked, not sent to anyone.
  await expect.poll(async () => (await liveSpore(sporeId))?.lockArgs, { timeout: 60_000 }).toBe(fanArgs);
  expect((await liveSpore(sporeId))!.capacity).toBe(shown);
  const spent = fanBefore - (await balance(fanArgs));
  expect(spent - shown).toBeGreaterThan(0n);
  expect(spent - shown).toBeLessThan(10_000n);
  const mintTx = (await rpc(env.CKB_RPC_URL!, "get_transaction", [row!.mint_tx_hash])) as { tx_status: { status: string } };
  expect(mintTx.tx_status.status).toBe("committed");
  await shots(fan.page, "3-kept", info.project.name);

  // Careless: minting twice is refused, through the page and the API.
  await fan.page.reload();
  await expect(fan.page.getByTestId("keepsake-keep")).toHaveCount(0);
  const again = await fan.page.request.post(`/api/keepsakes/r/${slug}/prepare`, { data: { lock: { codeHash: SECP, hashType: "type", args: fanArgs } } });
  expect(again.status()).toBe(409);
  expect(((await again.json()) as { error: string }).error).toMatch(/already kept/);

  // The holder opens it by signing with the wallet that holds it; the file is byte for byte.
  await fan.page.getByRole("button", { name: "I hold it: sign with my test wallet" }).click();
  await expect(fan.page.getByTestId("keepsake-holder-ok")).toBeVisible({ timeout: 60_000 });
  await fan.page.getByTestId("keepsake-open").click();
  await expect(fan.page.getByTestId("keepsake-opened")).toBeVisible({ timeout: 60_000 });
  const href = (await fan.page.getByTestId("keepsake-download").getAttribute("href"))!;
  const opened = await fan.page.evaluate(async (u) => Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), href);
  expect(sha(Uint8Array.from(opened))).toBe(sha(plain));
  await shots(fan.page, "4-holder", info.project.name);

  // Careless holder challenges, against the API: forged, altered, replayed and expired.
  const challenge = async () => ((await (await fan.page.request.post(`/api/keepsakes/${row!.id}/challenge`)).json()) as { message: string }).message;
  const open = (message: string, s: ccc.Signature) => fan.page.request.post(`/api/keepsakes/${row!.id}/open`, { data: { message, signature: { signature: s.signature, identity: s.identity, signType: s.signType } } });
  const m1 = await challenge();
  const forged = await (await open(m1, await signWith(`0x${"5a".repeat(32)}`, m1))).json() as { kind: string };
  expect(forged.kind).toBe("not-held");
  const m2 = await challenge();
  const altered = await open(m2.replace(/nonce:.*/, "nonce:AAAAAAAAAAAAAAAAAAAAAAAA"), await signWith(fanKey, m2));
  expect(altered.status()).toBe(403);
  const m3 = await challenge();
  const sig3 = await signWith(fanKey, m3);
  expect((await open(m3, sig3)).status()).toBe(200);
  const replay = await open(m3, sig3);
  expect(replay.status()).toBe(403);
  expect(((await replay.json()) as { error: string }).error).toMatch(/already used/);
  const m4 = await challenge();
  // The server writes and checks expiry on its own clock; the database's clock may differ (WSL).
  await query("update keepsake_challenges set expires_at = $2 where message = $1", [m4, new Date(Date.now() - 60_000)]);
  const expired = await open(m4, await signWith(fanKey, m4));
  expect(expired.status()).toBe(403);
  expect(((await expired.json()) as { error: string }).error).toMatch(/expired/);
  const wrongSig = await challenge();
  const tampered = await signWith(fanKey, `${wrongSig}x`);
  expect((await open(wrongSig, tampered)).status()).toBe(403);

  // A friend, in their own browser, can't open it yet, and shares their wallet address.
  const friend = await signUp(await browser.newContext(info.project.use), "kc", errors);
  await friend.page.goto(`/r/${slug}`);
  await friend.page.getByRole("button", { name: "I hold it: sign with my test wallet" }).click();
  await expect(friend.page.getByTestId("keepsake-error")).toContainText("doesn't hold", { timeout: 60_000 });
  const friendAddress = (await friend.page.getByTestId("keepsake-wallet-address").textContent())!.trim();
  const friendArgs = argsOf(await devKey(friend.page.request));
  await shots(friend.page, "5-not-holder", info.project.name);

  // The fan gives it to the friend from their wallet.
  await fan.page.getByTestId("keepsake-gift-to").fill(friendAddress);
  await fan.page.getByTestId("keepsake-give").click();
  await expect.poll(async () => (await liveSpore(sporeId))?.lockArgs, { timeout: 180_000 }).toBe(friendArgs);
  expect((await liveSpore(sporeId))!.capacity).toBe(shown);
  await expect(fan.page.getByTestId("keepsake-holder")).toHaveAttribute("data-args", friendArgs, { timeout: 60_000 });

  // Access moved with it: the old holder is refused, the new one admitted.
  await fan.page.reload();
  await fan.page.getByRole("button", { name: "I hold it: sign with my test wallet" }).click();
  await expect(fan.page.getByTestId("keepsake-error")).toContainText("doesn't hold", { timeout: 60_000 });
  await friend.page.reload();
  await friend.page.getByRole("button", { name: "I hold it: sign with my test wallet" }).click();
  await expect(friend.page.getByTestId("keepsake-holder-ok")).toBeVisible({ timeout: 60_000 });
  await friend.page.getByTestId("keepsake-open").click();
  const friendHref = (await friend.page.getByTestId("keepsake-download").getAttribute("href", { timeout: 60_000 }))!;
  const friendOpened = await friend.page.evaluate(async (u) => Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), friendHref);
  expect(sha(Uint8Array.from(friendOpened))).toBe(sha(plain));
  await shots(friend.page, "6-new-holder", info.project.name);

  // The friend melts it: the Spore is gone and its CKB is back in the friend's wallet, less a fee.
  const friendBefore = await balance(friendArgs);
  await friend.page.getByTestId("keepsake-melt").click();
  await friend.page.getByTestId("keepsake-melt-confirm").click();
  await expect.poll(async () => liveSpore(sporeId), { timeout: 180_000 }).toBeNull();
  await expect.poll(async () => (await balance(friendArgs)) - friendBefore, { timeout: 60_000 }).toBeGreaterThan(shown - 10_000n);
  expect((await balance(friendArgs)) - friendBefore).toBeLessThanOrEqual(shown);
  await expect(friend.page.getByTestId("keepsake-status")).toHaveText("Melted", { timeout: 60_000 });
  await shots(friend.page, "7-melted", info.project.name);
  // A melted keepsake can't be opened or kept again.
  expect((await friend.page.request.post(`/api/keepsakes/${row!.id}/challenge`)).status()).toBe(410);
  expect((await fan.page.request.post(`/api/keepsakes/r/${slug}/prepare`, { data: { lock: { codeHash: SECP, hashType: "type", args: fanArgs } } })).status()).toBe(409);
  const events = await query<{ action: string }>("select action from keepsake_events where keepsake_id = $1 order by created_at", [row!.id]);
  expect(events.map((e) => e.action).filter((a) => a !== "open" && a !== "refused")).toEqual(["mint", "gift", "melt"]);

  await stop();
  expect(errors).toEqual([]);
});

test("a club month kept on chain shows its holder a member pass, and a tip receipt offers nothing", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "ke", errors);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Membership/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("Club name").fill("Keepsake club");
  // At least the ~307 CKB this keepsake locks (ADR-174).
  await creator.page.getByLabel("Monthly price (CKB)").fill("320");
  await creator.page.getByLabel("Perk 1").fill("A members-only sheet each month");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-club-block")).toContainText("Live", { timeout: 60_000 });
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });

  const fan = await person(await browser.newContext(info.project.use), "kf", errors);
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("club-block").click();
  await fan.page.getByRole("button", { name: "Join for 320 CKB" }).click();
  await expect(fan.page.locator(".alert, [data-testid='club'][data-state='active']").first()).toBeVisible({ timeout: 300_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  const slugOf = async () => (await query<{ slug: string }>("select r.public_slug as slug from receipts r join payment_requests p on p.id = r.payment_request_id join users u on u.id = p.payer_user_id where u.handle = $1 and p.purpose = 'membership'", [fan.handle]))[0]?.slug;
  await expect.poll(slugOf, { timeout: 120_000 }).toBeTruthy();
  const slug = (await slugOf())!;
  const [membership] = await query<{ end: Date }>("select m.current_period_end as end from memberships m join users u on u.id = m.member_user_id where u.handle = $1", [fan.handle]);

  await fan.page.goto(`/r/${slug}`);
  await expect(fan.page.getByTestId("keepsake-card")).toHaveAttribute("data-state", "offer");
  await fan.page.getByTestId("keepsake-keep").click();
  await fan.page.getByRole("button", { name: "Use my test wallet (dev chain)" }).click();
  await expect(fan.page.getByTestId("keepsake-locks")).toBeVisible({ timeout: 300_000 });
  // A club month carries its paid-until time: 4 bytes more than an unlock.
  expect(BigInt((await fan.page.getByTestId("keepsake-locks").getAttribute("data-shannons"))!)).toBe(307n * CKB);
  await fan.page.getByTestId("keepsake-sign").click();
  await expect(fan.page.getByTestId("keepsake-status")).toHaveText("On chain", { timeout: 180_000 });
  const [row] = await query<{ spore_id: string; valid_until: Date }>("select k.spore_id, k.valid_until from keepsakes k join receipts r on r.payment_request_id = k.payment_request_id where r.public_slug = $1", [slug]);
  expect(Math.abs(row!.valid_until.getTime() - membership!.end.getTime())).toBeLessThan(60_000);
  await expect.poll(async () => (await liveSpore(row!.spore_id))?.lockArgs, { timeout: 60_000 }).toBe(argsOf(await devKey(fan.page.request)));

  await fan.page.getByRole("button", { name: "I hold it: sign with my test wallet" }).click();
  await expect(fan.page.getByTestId("keepsake-holder-ok")).toContainText("Keepsake club", { timeout: 60_000 });
  await expect(fan.page.getByTestId("keepsake-holder-ok")).toContainText("A members-only sheet each month");
  await expect(fan.page.getByTestId("keepsake-holder-ok")).toContainText("paid until");
  await shots(fan.page, "8-member-pass", info.project.name);

  // A tip is never offered as a keepsake, and the API refuses one.
  const tipSlug = (await query<{ slug: string }>("select r.public_slug as slug from receipts r join payment_requests p on p.id = r.payment_request_id where p.purpose <> 'membership' and p.purpose <> 'unlock' and p.purpose <> 'shop_item' limit 1"))[0]?.slug;
  if (tipSlug) {
    await fan.page.goto(`/r/${tipSlug}`);
    await expect(fan.page.getByTestId("keepsake-card")).toHaveCount(0);
    expect((await fan.page.request.post(`/api/keepsakes/r/${tipSlug}/prepare`, { data: { lock: { codeHash: SECP, hashType: "type", args: `0x${"00".repeat(20)}` } } })).status()).toBe(400);
  }
  await stop();
  expect(errors).toEqual([]);
});
