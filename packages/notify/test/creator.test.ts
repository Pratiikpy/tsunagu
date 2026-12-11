/**
 * The creator's pocket running out of payment slots while she is away (LLD §7 `pool.low`, audit 05
 * P2-12): a creator with something on sale is told to open Tsunagu before fans are turned away, once
 * a day; nobody else is.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { eq } from "drizzle-orm";
import { blocks, campaignParticipants, campaigns, hashPool, paymentRequests, pockets, schema, users } from "@tsunagu/db";
import { heldInClosedOrdersDue, POOL_LOW_AT, poolLowDue } from "../src/index.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_notify_creator_${Date.now()}`;
let admin: pg.Pool, pool: pg.Pool, db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "../db/migrations" });
});
afterAll(async () => { await pool.end(); await admin.query(`DROP DATABASE ${NAME}`); await admin.end(); });

let seq = 0;
const hex = () => `0x${(++seq).toString(16).padStart(64, "0")}`;
const HOUR = 3_600_000;

async function creator(handle: string, o: { slots: number; selling?: boolean; seenAgoMs?: number; helperSeenAgoMs?: number; lightningSlots?: number }) {
  const [u] = await db.insert(users).values({ handle, displayName: handle }).returning({ id: users.id });
  const id = u!.id;
  await db.insert(pockets).values({ userId: id, rootSignerPubkey: hex(), tenantId: hex(), tokenCiphertext: "sealed", lastSeenAt: new Date(Date.now() - (o.seenAgoMs ?? 2 * HOUR)) });
  if (o.helperSeenAgoMs !== undefined) {
    await db.insert(pockets).values({ userId: id, role: "helper", rootSignerPubkey: hex(), tenantId: hex(), tokenCiphertext: "sealed", lastSeenAt: new Date(Date.now() - o.helperSeenAgoMs) });
  }
  if (o.selling !== false) await db.insert(blocks).values({ userId: id, type: "shop_item", position: 0, status: "live", title: "Prints" });
  for (let i = 0; i < o.slots; i++) await db.insert(hashPool).values({ userId: id, paymentHash: hex() });
  for (let i = 0; i < (o.lightningSlots ?? 0); i++) await db.insert(hashPool).values({ userId: id, paymentHash: hex(), hashAlgorithm: "sha256" });
  return id;
}

describe("poolLowDue", () => {
  test("an away creator with few payment slots left and something on sale is told, once a day", async () => {
    const low = await creator("pool_low", { slots: 2, lightningSlots: 20 });
    const empty = await creator("pool_empty", { slots: 0 });
    const plenty = await creator("pool_plenty", { slots: POOL_LOW_AT + 5 });
    const notSelling = await creator("pool_noshop", { slots: 0, selling: false });
    const open = await creator("pool_open", { slots: 0, seenAgoMs: 5_000 });
    const withHelper = await creator("pool_helper", { slots: 0, helperSeenAgoMs: 5_000 });
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const due = await poolLowDue(db, now);
    const who = due.map((d) => d.userId);
    expect(who).toContain(low);
    expect(who).toContain(empty);
    for (const id of [plenty, notSelling, open, withHelper]) expect(who).not.toContain(id);
    const d = due.find((x) => x.userId === low)!;
    expect(d.kind).toBe("pocket.pool_low");
    expect(d.subject).toBe(`${low}:${day}`);
    expect(d.message.url).toBe("/pocket");
    expect(d.message.body).toMatch(/2 /);
    expect(due.find((x) => x.userId === empty)!.message.body).toMatch(/wait/i);
    // The next day is a new subject, so a creator still away is told again then.
    const next = new Date(now.getTime() + 24 * HOUR);
    const tomorrow = await poolLowDue(db, next);
    expect(tomorrow.find((x) => x.userId === low)!.subject).toBe(`${low}:${next.toISOString().slice(0, 10)}`);
  });
});

describe("heldInClosedOrdersDue", () => {
  test("an away creator is told to give held money back; each fan learns the latest date it returns by itself", async () => {
    const maker = await creator("rel_maker", { slots: 40 });
    const [fanRow] = await db.insert(users).values({ handle: "rel_fan", displayName: "Rel Fan" }).returning({ id: users.id });
    const fan = fanRow!.id;
    const [b] = await db.insert(blocks).values({ userId: maker, type: "group_order", position: 1, status: "live", title: "Zine run" }).returning({ id: blocks.id });
    const [c] = await db.insert(campaigns).values({ blockId: b!.id, kind: "group_order", targetCount: 5, unitPriceMinor: 100_000_000n, deadlineAt: new Date(Date.now() - HOUR), status: "closing", closedReason: "deadline" })
      .returning({ id: campaigns.id });
    const returnsAt = new Date(Date.UTC(2026, 11, 12, 19, 34));
    async function hold(payer: string | null, lock: Date | null) {
      const h = hex();
      const [r] = await db.insert(paymentRequests).values({
        payeeUserId: maker, payerUserId: payer, purpose: "group_order", paymentHash: h, invoiceAddress: "fibd1", assetId: "ckb", assetAmount: 99_000_000n, platformFee: 1_000_000n,
        kind: "hold", status: "held", holdDeadlineAt: new Date(), expiresAt: new Date(), idempotencyKey: `k-${h}`, lockExpiresAt: lock,
      }).returning({ id: paymentRequests.id });
      await db.insert(campaignParticipants).values({ campaignId: c!.id, payerUserId: payer, paymentRequestId: r!.id, status: "held", pledge: {} });
      return r!.id;
    }
    const mine = await hold(fan, returnsAt);
    await hold(null, null);
    const now = new Date();
    const due = await heldInClosedOrdersDue(db, now);
    const release = due.find((d) => d.kind === "order.release")!;
    expect(release.userId).toBe(maker);
    expect(release.subject).toBe(`${c!.id}:release:${now.toISOString().slice(0, 10)}`);
    expect(release.message.title).toMatch(/2 people's money/);
    expect(release.message.body).toMatch(/12 Dec 19:34 UTC/);
    const returning = due.filter((d) => d.kind === "order.returning");
    expect(returning).toHaveLength(1); // the hold with no known date, and no payer, isn't promised a date
    expect(returning[0]!.userId).toBe(fan);
    expect(returning[0]!.subject).toBe(`${mine}:returning`);
    expect(returning[0]!.message.title).toMatch(/1 CKB is coming back/);
    expect(returning[0]!.message.body).toMatch(/rel_maker opens Tsunagu/);
    // Once she opens Tsunagu (her pocket gives it back), she is no longer asked to.
    await db.update(pockets).set({ lastSeenAt: new Date() }).where(eq(pockets.userId, maker));
    expect((await heldInClosedOrdersDue(db, new Date())).some((d) => d.kind === "order.release")).toBe(false);
  });
});
