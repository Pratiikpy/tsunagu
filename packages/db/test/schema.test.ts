import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as s from "../src/schema.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_test_${Date.now()}`;
let admin: pg.Pool, pool: pg.Pool, db: ReturnType<typeof drizzle<typeof s>>;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  db = drizzle(pool, { schema: s });
  await migrate(db, { migrationsFolder: "migrations" });
});
afterAll(async () => {
  await pool.end();
  await admin.query(`DROP DATABASE ${NAME}`);
  await admin.end();
});

describe("schema (applied to a real PostgreSQL)", () => {
  test("ids are UUIDv7 and amounts round-trip as exact bigint (u128 fits)", async () => {
    const [u] = await db.insert(s.users).values({ handle: "mika_draws" }).returning();
    expect(u!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    const big = 2n ** 127n + 12345n;
    const [r] = await db.insert(s.paymentRequests).values({
      payeeUserId: u!.id, purpose: "tip", paymentHash: "0x01", invoiceAddress: "fibd1", assetId: "ckb", assetAmount: big,
      kind: "instant", expiresAt: new Date(Date.now() + 3600_000), platformFee: 0n, idempotencyKey: "k1",
    }).returning();
    const [back] = await db.select().from(s.paymentRequests).where(eq(s.paymentRequests.id, r!.id));
    expect(back!.assetAmount).toBe(big);
  });

  test("a creator's hide is its own mark, apart from the fan's private choice (audit 06 follow-up, N4)", async () => {
    const [u] = await db.insert(s.users).values({ handle: "note_keeper" }).returning();
    const [r] = await db.insert(s.paymentRequests).values({
      payeeUserId: u!.id, purpose: "tip", paymentHash: "0x0a", invoiceAddress: "fibd1", assetId: "ckb", assetAmount: 1n,
      kind: "instant", expiresAt: new Date(Date.now() + 3600_000), platformFee: 0n, idempotencyKey: "note-k1",
    }).returning();
    const [m] = await db.insert(s.messages).values({ paymentRequestId: r!.id, body: "just for you", public: false }).returning();
    expect(m!.hiddenAt).toBeNull();
    await db.update(s.messages).set({ hiddenAt: new Date() }).where(eq(s.messages.id, m!.id));
    await db.update(s.messages).set({ hiddenAt: null }).where(eq(s.messages.id, m!.id));
    const [back] = await db.select().from(s.messages).where(eq(s.messages.id, m!.id));
    expect(back!.public).toBe(false);
  });

  test("the database rejects a malformed handle", async () => {
    await expect(db.insert(s.users).values({ handle: "Bad Handle" })).rejects.toThrow();
  });

  test("a hold must have a deadline; amounts must be positive", async () => {
    const [u] = await db.insert(s.users).values({ handle: "hold_test" }).returning();
    const base = { payeeUserId: u!.id, purpose: "join", invoiceAddress: "x", assetId: "ckb", expiresAt: new Date(), platformFee: 0n };
    await expect(db.insert(s.paymentRequests).values({ ...base, paymentHash: "0x02", assetAmount: 1n, kind: "hold", idempotencyKey: "k2" })).rejects.toThrow();
    await expect(db.insert(s.paymentRequests).values({ ...base, paymentHash: "0x03", assetAmount: 0n, kind: "instant", idempotencyKey: "k3" })).rejects.toThrow();
  });

  test("a campaign deadline beyond 13 days is refused", async () => {
    const [u] = await db.insert(s.users).values({ handle: "camp_test" }).returning();
    const [b] = await db.insert(s.blocks).values({ userId: u!.id, type: "group_order", position: 0 }).returning();
    await expect(db.insert(s.campaigns).values({ blockId: b!.id, kind: "group_order", targetCount: 10, deadlineAt: new Date(Date.now() + 14 * 86400_000) })).rejects.toThrow();
    await db.insert(s.campaigns).values({ blockId: b!.id, kind: "group_order", targetCount: 10, deadlineAt: new Date(Date.now() + 12 * 86400_000) });
  });

  test("a message over 280 characters is refused", async () => {
    const [u] = await db.insert(s.users).values({ handle: "msg_test" }).returning();
    const [r] = await db.insert(s.paymentRequests).values({ payeeUserId: u!.id, purpose: "tip", paymentHash: "0x04", invoiceAddress: "x", assetId: "ckb",
      assetAmount: 5n, kind: "instant", expiresAt: new Date(), platformFee: 0n, idempotencyKey: "k4" }).returning();
    await expect(db.insert(s.messages).values({ paymentRequestId: r!.id, body: "x".repeat(281) })).rejects.toThrow();
    await db.insert(s.messages).values({ paymentRequestId: r!.id, body: "🌸".repeat(280) });
  });

  test("the payment hash and the payer's idempotency key are unique", async () => {
    const [u] = await db.insert(s.users).values({ handle: "uniq_test" }).returning();
    const row = { payeeUserId: u!.id, payerUserId: u!.id, purpose: "tip", invoiceAddress: "x", assetId: "ckb", assetAmount: 5n, kind: "instant" as const,
      expiresAt: new Date(), platformFee: 0n };
    await db.insert(s.paymentRequests).values({ ...row, paymentHash: "0x05", idempotencyKey: "same" });
    await expect(db.insert(s.paymentRequests).values({ ...row, paymentHash: "0x05", idempotencyKey: "other" })).rejects.toThrow();
    await expect(db.insert(s.paymentRequests).values({ ...row, paymentHash: "0x06", idempotencyKey: "same" })).rejects.toThrow();
    const n = await db.execute(sql`select count(*)::int as n from payment_requests where payment_hash in ('0x05','0x06')`);
    expect(n.rows[0]).toEqual({ n: 1 });
  });

  test("the guided start keeps reached and done once per person and step, but every failure", async () => {
    const [u] = await db.insert(s.users).values({ handle: "guide_person" }).returning();
    const ev = (step: string, outcome: string) => db.insert(s.onboardingEvents).values({ userId: u!.id, step, outcome, network: "testnet" }).onConflictDoNothing();
    await ev("wallet", "done"); await ev("wallet", "done");
    await ev("faucet", "failed"); await ev("faucet", "failed");
    const rows = await db.execute(sql`select step, outcome, count(*)::int as n from onboarding_events group by 1, 2 order by 1, 2`);
    expect(rows.rows).toEqual([{ step: "faucet", outcome: "failed", n: 2 }, { step: "wallet", outcome: "done", n: 1 }]);
    await expect(db.insert(s.onboardingEvents).values({ userId: u!.id, step: "dance", outcome: "done", network: "testnet" })).rejects.toThrow();
    await expect(db.insert(s.onboarding).values({ userId: u!.id, network: "moon" })).rejects.toThrow();
    await expect(db.insert(s.onboarding).values({ userId: u!.id, network: "testnet", walletKind: "metamask" })).rejects.toThrow();
  });
});
