import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { addTipJar, env, hubChannel, onTestnet, person, signUp, startMining } from "./helpers";

/**
 * Audit 06 follow-up (audit/FIX-security-2.md), driven from outside: a file over the proxy's 10 MB
 * body copy is stored whole, sold and opened byte for byte; the session cookie and its lifetime; a
 * members-only club picture; a backup whose version ran ahead; the reserve relay's refusal.
 */
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function query<T>(sql: string, params: unknown[]): Promise<T[]> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try { return (await db.query(sql, params)).rows as T[]; } finally { await db.end(); }
}

async function serve(page: Page) {
  await page.goto("/pocket");
  const open = page.getByRole("button", { name: "Open my pocket" });
  if (await open.isVisible().catch(() => false)) await open.click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

test("an unlock over 10 MB is stored whole, sold, and opens byte for byte (N1)", async ({ browser }, info) => {
  test.skip(onTestnet || info.project.name !== "phone", "dev chain, one run");
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  const stop = startMining();
  // 12 MiB of varied bytes: well past the 10 MB the proxy would have cut it at.
  const plain = Buffer.alloc(12 * 1024 * 1024);
  for (let i = 0; i < plain.length; i += 4) plain.writeUInt32LE((i * 2654435761) >>> 0, i);
  const creator = await person(await browser.newContext(info.project.use), "big", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Unlock/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const blockId = creator.page.url().split("/").pop()!;
  await creator.page.getByLabel("File fans unlock").setInputFiles({ name: "big-pack.bin", mimeType: "application/octet-stream", buffer: plain });
  await creator.page.getByLabel("Title").fill("Big brush pack");
  await creator.page.getByLabel("Price (CKB)").fill("3");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-unlock-block").or(creator.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
  await expect(creator.page.locator(".alert")).toHaveCount(0);

  // The stored ciphertext is the whole file: at least the plaintext's length, on disk and in the record.
  const [asset] = await query<{ key: string; bytes: string }>("select m.storage_key as key, m.bytes::text as bytes from media_assets m where m.block_id = $1 order by m.created_at desc limit 1", [blockId]);
  expect(Number(asset!.bytes)).toBe(plain.length);
  expect(statSync(join(process.cwd(), ".media", asset!.key)).size).toBeGreaterThan(plain.length);

  await serve(creator.page);
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);
  const fan = await person(await browser.newContext(info.project.use), "bigf", errors);
  await fan.page.goto(`/${creator.handle}/unlock?b=${blockId}`);
  await fan.page.getByRole("button", { name: "Unlock for 3 CKB" }).click();
  await expect(fan.page.getByTestId("unlock-opened").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 420_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  const href = (await fan.page.getByTestId("unlock-download").getAttribute("href"))!;
  const openedSha = await fan.page.evaluate(async (u) => {
    const buf = await (await fetch(u)).arrayBuffer();
    const d = await crypto.subtle.digest("SHA-256", buf);
    return { len: buf.byteLength, hex: Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("") };
  }, href);
  expect(openedSha.len).toBe(plain.length);
  expect(openedSha.hex).toBe(sha(plain));
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(297_000_000n);

  // From another site, the upload route (which skips the proxy) refuses before reading anything.
  const cross = await creator.page.request.post(`/api/unlocks/${blockId}/asset`, { headers: { origin: "https://evil.example", "content-type": "application/octet-stream" }, data: Buffer.from("TSU1") });
  expect(cross.status()).toBe(403);
  // A body shorter than it declares is refused: unit-tested (test/upload-stream.test.ts); an HTTP
  // client always sends the length of what it sends, so it is not driven from here.
  await stop();
  expect(errors).toEqual([]);
});

test("the session cookie: its name and flags, a 14-day idle end, and sign-out ends it (ADR-210)", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run");
  const errors: string[] = [];
  const context = await browser.newContext(info.project.use);
  const { page, handle } = await signUp(context, "ck", errors);
  const cookie = (await context.cookies()).find((c) => c.name === "tsunagu_session" || c.name === "__Host-tsunagu_session");
  // A local http server keeps the plain name; https uses __Host- (unit-tested; no https here).
  expect(cookie?.name).toBe("tsunagu_session");
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");
  expect(cookie!.expires * 1000).toBeGreaterThan(Date.now() + 29 * 86_400_000);
  const [s] = await query<{ expires: Date; created: Date }>("select s.expires_at as expires, s.created_at as created from sessions s join users u on u.id = s.user_id where u.handle = $1 order by s.created_at desc limit 1", [handle]);
  const idle = s!.expires.getTime() - s!.created.getTime();
  expect(idle).toBeGreaterThan(13.9 * 86_400_000);
  expect(idle).toBeLessThan(14.1 * 86_400_000);
  // An idle end passed: signed out.
  // The server's clock decides, so the end is set a minute behind it (the database's clock may differ).
  await query("update sessions set expires_at = $2 where user_id = (select id from users where handle = $1)", [handle, new Date(Date.now() - 60_000)]);
  expect((await page.request.get("/api/me/passkeys")).status()).toBe(401);
  // A step-up grant, with no passkey check, is refused for attaching a pocket.
  const { page: page2 } = await signUp(await browser.newContext(info.project.use), "ck2", errors);
  const reg = await page2.request.post("/api/pocket/register", { headers: { "x-step-up": "made-up" }, data: { request: { root_signer_pubkey: "02" + "11".repeat(32) } } });
  expect(reg.status()).toBe(403);
  // Sign-out deletes the session; the old cookie no longer works.
  await page2.request.post("/api/auth/logout");
  expect((await page2.request.get("/api/me/passkeys")).status()).toBe(401);
  expect(errors).toEqual([]);
});

test("a picture in a members-only club post opens for members and the creator only (N5)", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run");
  const errors: string[] = [];
  const creator = await signUp(await browser.newContext(info.project.use), "cpic", errors);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Membership/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const blockId = creator.page.url().split("/").pop()!;
  await creator.page.getByLabel("Club name").fill("Picture club");
  await creator.page.getByLabel("Monthly price (CKB)").fill("3");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect.poll(async () => (await query<{ status: string }>("select status::text as status from blocks where id = $1", [blockId]))[0]?.status, { timeout: 60_000 }).toBe("live");
  // A JPEG drawn in the page, uploaded as the creator.
  const jpeg = Buffer.from(await creator.page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 200; c.height = 120;
    const ctx = c.getContext("2d")!; ctx.fillStyle = "#F4B9C4"; ctx.fillRect(0, 0, 200, 120);
    return c.toDataURL("image/jpeg").split(",")[1]!;
  }), "base64");
  const up = await creator.page.request.post("/api/images", { headers: { "content-type": "image/jpeg" }, data: jpeg });
  expect(up.status()).toBe(201);
  const imageId = ((await up.json()) as { id: string }).id;
  const post = await creator.page.request.post(`/api/clubs/${blockId}/posts`, { data: { body: "Members-only sketch", imageId } });
  expect(post.status()).toBe(201);

  const mine = await creator.page.request.get(`/api/images/${imageId}`);
  expect(mine.status()).toBe(200);
  expect(mine.headers()["cache-control"]).toBe("private, no-store");
  const stranger = await signUp(await browser.newContext(info.project.use), "cpis", errors);
  expect((await stranger.page.request.get(`/api/images/${imageId}`)).status()).toBe(404);
  const anon = await browser.newContext(info.project.use);
  expect((await anon.request.get(`/api/images/${imageId}`)).status()).toBe(404);
  // A member with a running month opens it. Fixture: the paid month is written directly (the payment
  // path itself is covered by organizer-clubs.spec.ts).
  const member = await signUp(await browser.newContext(info.project.use), "cpim", errors);
  await query(`insert into memberships (id, block_id, member_user_id, status, months_paid, current_period_end)
    select gen_random_uuid(), $1, u.id, 'active', 1, now() + interval '20 days' from users u where u.handle = $2`, [blockId, member.handle]);
  expect((await member.page.request.get(`/api/images/${imageId}`)).status()).toBe(200);
  expect(errors).toEqual([]);
});

test("a backup whose version ran far ahead is saved as the server's next one, and the pocket keeps signing (N12)", async ({ browser }, info) => {
  test.skip(onTestnet || info.project.name !== "phone", "dev chain, one run");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "kv", errors);
  await addTipJar(creator.page);
  const kitVersion = async () => Number((await query<{ v: string }>("select k.version::text as v from pocket_kits k join pockets p on p.id = k.pocket_id join users u on u.id = p.user_id where u.handle = $1 and p.status = 'active' and p.role = 'main'", [creator.handle]))[0]?.v ?? 0);
  const stored = await kitVersion();
  expect(stored).toBeGreaterThan(0);
  // Leave the pocket, and move its counter 300 ahead, as 300 failed saves would.
  await creator.page.goto("/home");
  await creator.page.evaluate(async (ahead) => {
    const hex = (s: string) => [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const db = await new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open("tsunagu-pocket-meta"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise<void>((res, rej) => { const tx = db.transaction("signer", "readwrite"); tx.objectStore("signer").put(hex(String(ahead)), hex("kit_version")); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
    db.close();
  }, stored + 300);
  await serve(creator.page);
  // A treat makes the pocket sign, and so save its backup first.
  const fan = await person(await browser.newContext(info.project.use), "kvf", errors);
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "5 CKB", exact: true }).click();
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 240_000 });
  await expect.poll(kitVersion, { timeout: 120_000 }).toBeGreaterThan(stored);
  expect(await kitVersion()).toBeLessThanOrEqual(stored + 64);
  await stop();
  // The one refusal that tells the pocket the saved version is expected (and logged by the browser);
  // nothing else may go wrong.
  const conflicts = errors.filter((e) => /status of 409/.test(e));
  expect(conflicts.length).toBeLessThanOrEqual(1);
  expect(errors.filter((e) => !/status of 409/.test(e))).toEqual([]);
});

test("the server relays only a pocket's fee-reserve sweep (L4)", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run");
  const errors: string[] = [];
  const { page } = await signUp(await browser.newContext(info.project.use), "sw", errors);
  const point = { tx_hash: `0x${"ab".repeat(32)}`, index: "0x0" };
  const tx = { version: "0x0", cell_deps: [], header_deps: [], inputs: [{ previous_output: point, since: "0x0" }],
    outputs: [{ capacity: "0x1", lock: { code_hash: `0x${"11".repeat(32)}`, hash_type: "data", args: "0x" }, type: null }, { capacity: "0x1", lock: { code_hash: `0x${"11".repeat(32)}`, hash_type: "data", args: "0x" }, type: null }],
    outputs_data: ["0x", "0x"], witnesses: ["0x"] };
  const r = await page.request.post("/api/hub/send-transaction", { data: { tx } });
  expect(r.status()).toBe(400);
  expect(((await r.json()) as { error: string }).error).toContain("fee reserve home");
  expect(errors).toEqual([]);
});
