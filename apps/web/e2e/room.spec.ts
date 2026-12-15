import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { addTipJar, creatorBlocks, env, person, rpc, signUp, startMining } from "./helpers";

const CKB = 100_000_000n;

/** What the creator's pocket can receive: the hub's side of her ready CKB channel (the operator's local balance). */
async function roomOf(channel: string): Promise<bigint> {
  const { channels } = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as { channels: Array<{ channel_id: string; local_balance: string }> };
  return BigInt(channels.find((c) => c.channel_id === channel)!.local_balance);
}

/** Whole CKB, rounded down: `share` of `room`. */
const part = (room: bigint, share: number) => (room * BigInt(Math.round(share * 1000)) / 1000n / CKB) * CKB;

async function sql<T>(query: string, values: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try { return (await db.query(query, values)).rows as T[]; } finally { await db.end(); }
}

/** A tip request (not paid): what a visitor's Pay asks the server for first. */
const askTip = (page: Page, handle: string, blockId: string, price: bigint, tag: string) => page.request.post("/api/payment-requests", {
  headers: { "idempotency-key": `${tag}-${Date.now()}-${Math.random()}` }, data: { handle, blockId, price: price.toString() },
});

/**
 * A join asked for and not paid: a fresh payment hash and a pledge bound to this order's terms (the
 * server checks the binding; the pledge's sealed secret is only opened at settlement).
 */
async function askJoin(page: Page, orderId: string, tag: string) {
  const view = (await (await page.request.get(`/api/campaigns/${orderId}`)).json()) as { terms: { statement: Record<string, unknown>; oracle_pubkey: string; oracle_nonce: string; creator_pubkey: string } };
  const hash = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const context = { payment_hash: hash, statement: view.terms.statement, oracle_pubkey: view.terms.oracle_pubkey, oracle_nonce: view.terms.oracle_nonce, creator_pubkey: view.terms.creator_pubkey };
  return page.request.post(`/api/campaigns/${orderId}/join`, {
    headers: { "idempotency-key": `${tag}-${Date.now()}` }, data: { paymentHash: hash, pledge: { context } },
  });
}

/**
 * Receiving room (ADR-23, ADR-25; lib/charge.ts reserveRoom). The hub's view of a pocket's room
 * shrinks only when money arrives, so the server must count what it has promised: unpaid joins (for
 * 10 minutes), payments waiting at the hub for an away payee, and requests asked for at the same
 * moment. Each check below uses amounts that fit the room alone but not together.
 */
test.describe("receiving room is reserved for promised payments (dev chain)", () => {
  test("an unpaid join holds room for 10 minutes, and two joins at once that fit only one get one place", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(900_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await person(await browser.newContext(info.project.use), "rmc", errors);
    await addTipJar(creator.page);
    const channel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
    const room = await roomOf(channel);
    expect(room).toBeGreaterThan(100n * CKB);
    // Three places at 30% of the room each: the whole order fits (0.891 of the room after the 1% fee).
    const price = part(room, 0.3);
    await creator.page.goto("/home/orders/new");
    await creator.page.getByLabel("What are you ordering?").fill("Room check: ceramic mugs");
    await creator.page.getByLabel("Price per person (CKB)").fill((price / CKB).toString());
    await creator.page.getByLabel("People needed").fill("3");
    await creator.page.getByRole("button", { name: "3 days", exact: true }).click();
    await creator.page.getByRole("button", { name: "Publish group order" }).click();
    await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
    await creator.page.getByRole("link", { name: "Go to my order" }).click();
    await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
    const orderId = creator.page.url().split("/").pop()!;
    const blocks = await creatorBlocks(creator.handle);
    const jar = blocks.find((b) => b.type === "tip")?.id ?? blocks[0]!.id;

    const [a, b, c] = [await signUp(await browser.newContext(info.project.use), "rma", errors), await signUp(await browser.newContext(info.project.use), "rmb", errors), await signUp(await browser.newContext(info.project.use), "rmd", errors)];

    // 1. A joins and doesn't pay (yet). A tip of 75% of the room fits alone but not beside A's place.
    const joinA = await askJoin(a.page, orderId, "join-a");
    expect(joinA.status()).toBe(200);
    const bigTip = part(room, 0.75);
    const refused = await askTip(b.page, creator.handle, jar, bigTip, "tip-big");
    expect(refused.status()).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toMatch(/the most this pocket can take at once is [\d,.]+ CKB/);

    // 2. After 10 minutes an unpaid join was abandoned and frees its room (ADR-25). Time is moved in the dev database.
    const { id: joinAId } = (await joinA.json()) as { id: string };
    await sql("update payment_requests set created_at = now() - interval '11 minutes' where id = $1", [joinAId]);
    const accepted = await askTip(b.page, creator.handle, jar, bigTip, "tip-big-later");
    expect(accepted.status()).toBe(200);
    const { id: bigTipId } = (await accepted.json()) as { id: string };
    await sql("update payment_requests set status = 'expired', expires_at = now() where id = $1", [bigTipId]);

    // 3. Half the room is promised to an open tip request; two joins of 0.297 of the room each arrive
    //    at the same moment. Either fits alone; together they don't. Exactly one is given the place.
    const half = await askTip(c.page, creator.handle, jar, part(room, 0.5), "tip-half");
    expect(half.status()).toBe(200);
    const both = await Promise.all([askJoin(b.page, orderId, "join-b"), askJoin(c.page, orderId, "join-c")]);
    expect(both.map((r) => r.status()).sort()).toEqual([200, 409]);
    const loser = both.find((r) => r.status() === 409)!;
    expect(((await loser.json()) as { error: string }).error).toMatch(/the most this pocket can take at once is [\d,.]+ CKB/);
    // The refused join left nothing behind: one open join for B or C, none for the other. A's join,
    // unpaid for over a minute with nothing sent, was let go when the others joined (ADR-58).
    const rows = await sql<{ n: string }>("select count(*)::text as n from campaign_participants where campaign_id = $1 and status = 'joining'", [orderId]);
    expect(rows[0]!.n).toBe("1");
    await stop();
    expect(errors).toEqual([]);
  });

  test("a treat waiting at the hub for an away creator keeps its room until it lands", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(900_000);
    const errors: string[] = [];
    const stop = startMining();
    const creatorCtx = await browser.newContext(info.project.use);
    const creator = await person(creatorCtx, "rwc", errors);
    const channel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
    const room = await roomOf(channel);
    const treat = part(room, 0.6);
    await addTipJar(creator.page, async (page) => {
      await page.getByLabel("Amount 1").fill((treat / CKB).toString());
      for (const n of [2, 3, 4]) await page.getByLabel(`Amount ${n}`).fill("");
    });
    const blocks = await creatorBlocks(creator.handle);
    const jar = blocks.find((b) => b.type === "tip")?.id ?? blocks[0]!.id;
    // She leaves: after a minute without her pocket she counts as away, and a treat waits at the hub.
    await creator.page.goto("/home");
    const fan = await person(await browser.newContext(info.project.use), "rwf", errors);
    const other = await signUp(await browser.newContext(info.project.use), "rwo", errors);
    await fan.page.waitForTimeout(65_000);
    const label = `${Number(treat / CKB).toLocaleString("en-US")} CKB`;
    await fan.page.goto(`/${creator.handle}/treat`);
    // The button also carries the local-money line under the figure, so match the amount at its start.
    await fan.page.getByRole("group", { name: "Treat amount" }).getByRole("button", { name: new RegExp(`^${label.replace(/[.,]/g, "\\$&")}\\b`) }).click();
    await fan.page.getByRole("button", { name: `Send ${label} treat` }).click();
    await expect(fan.page.getByTestId("tip-waiting")).toBeVisible({ timeout: 120_000 });
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-room-waiting.png`, fullPage: true });

    // The truth behind the screen: the request is genuinely 'waiting' (sent, held at the hub), and
    // the hub's view of the creator's room has not shrunk yet.
    const [waiting] = await sql<{ id: string; status: string }>("select pr.id, pr.status from payment_requests pr join users u on u.id = pr.payee_user_id where u.handle = $1 and pr.purpose = 'tip'", [creator.handle]);
    expect(waiting!.status).toBe("waiting");
    expect(await roomOf(channel)).toBe(room);
    // Another 60% treat fits the hub's view alone, but not beside the waiting one: refused, nothing asked of anyone.
    const second = await askTip(other.page, creator.handle, jar, treat, "second");
    expect(second.status()).toBe(409);
    expect(((await second.json()) as { error: string }).error).toMatch(/the most this pocket can take at once is [\d,.]+ CKB/);

    // She comes back: the waiting treat lands, the hub's view shrinks by it, and it is no longer promised twice.
    await creator.page.goto("/pocket");
    await creator.page.getByRole("button", { name: "Open my pocket" }).click();
    await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
    await expect.poll(async () => room - (await roomOf(channel)), { timeout: 60_000 }).toBe(treat * 99n / 100n);
    const [landed] = await sql<{ status: string }>("select status from payment_requests where id = $1", [waiting!.id]);
    expect(landed!.status).toBe("paid");
    // Room left is about 40% of the start: another 60% treat is still refused.
    expect((await askTip(other.page, creator.handle, jar, treat, "after")).status()).toBe(409);
    await stop();
    expect(errors).toEqual([]);
  });
});
