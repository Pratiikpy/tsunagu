/**
 * Notifications across a long worker outage (audit 05, P2-13): what landed while the worker was down
 * is still sent once it is back, nothing is sent twice, and a fresh deployment never replays history.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import pg from "pg";
import { notificationLog, paymentRequests, pushSubscriptions, receipts, schema, users, workerState } from "@tsunagu/db";
import { NOTIFY_LOOKBACK_MS, notifyWindowStart, NOTIFY_MAX_CATCH_UP_MS, NOTIFY_WATERMARK_KEY, runNotifications, type Sender } from "../src/index.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_notify_mark_${Date.now()}`;
let admin: pg.Pool, pool: pg.Pool, db: ReturnType<typeof drizzle<typeof schema>>;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "../db/migrations" });
});
afterAll(async () => { await pool.end(); await admin.query(`DROP DATABASE ${NAME}`); await admin.end(); });

describe("notifyWindowStart", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  test("no watermark (a fresh deployment): the usual lookback only", () => {
    expect(notifyWindowStart(now, null).getTime()).toBe(now.getTime() - NOTIFY_LOOKBACK_MS);
  });
  test("a recent watermark never narrows the lookback (quiet hours still find a held push)", () => {
    expect(notifyWindowStart(now, new Date(now.getTime() - 60_000)).getTime()).toBe(now.getTime() - NOTIFY_LOOKBACK_MS);
  });
  test("after an outage it reaches back to the watermark, with a margin", () => {
    const mark = new Date(now.getTime() - 2 * DAY);
    expect(notifyWindowStart(now, mark).getTime()).toBeLessThan(mark.getTime());
    expect(notifyWindowStart(now, mark).getTime()).toBeGreaterThan(mark.getTime() - HOUR);
  });
  test("never further back than the catch-up limit", () => {
    expect(notifyWindowStart(now, new Date(now.getTime() - 400 * DAY)).getTime()).toBe(now.getTime() - NOTIFY_MAX_CATCH_UP_MS);
  });
});

describe("a worker down for two days", () => {
  test("sends what landed while it was down, once, and moves its watermark", async () => {
    const [maker] = await db.insert(users).values({ handle: "maker_wm", displayName: "Maker", notifyPrefs: { off: [], quietHours: false, timeZone: "UTC" } }).returning({ id: users.id });
    const [fan] = await db.insert(users).values({ handle: "fan_wm", displayName: "Fan" }).returning({ id: users.id });
    await db.insert(pushSubscriptions).values({ userId: maker!.id, endpoint: "https://fcm.googleapis.com/fcm/send/wm", p256dh: "p", auth: "a" });
    const now = new Date();
    // The worker last finished a run two days ago; a treat landed 30 hours ago, while it was down.
    await db.insert(workerState).values({ key: NOTIFY_WATERMARK_KEY, at: new Date(now.getTime() - 2 * DAY) });
    const landed = new Date(now.getTime() - 30 * HOUR);
    const [r] = await db.insert(paymentRequests).values({
      payeeUserId: maker!.id, payerUserId: fan!.id, purpose: "tip", paymentHash: `0x${"ab".repeat(32)}`, invoiceAddress: "fibd1", assetId: "ckb", assetAmount: 495_000_000n,
      kind: "instant", status: "paid", expiresAt: new Date(now.getTime() + HOUR), platformFee: 5_000_000n, idempotencyKey: "wm-1", createdAt: landed, updatedAt: landed,
    }).returning({ id: paymentRequests.id });
    await db.insert(receipts).values({ paymentRequestId: r!.id, publicSlug: "wmslug", payerLabel: "fan_wm", payeeHandle: "maker_wm", summary: {} });
    // updatedAt has an $onUpdate default only; make sure the row really reads as 30 hours old.
    await db.update(paymentRequests).set({ updatedAt: landed }).where(eq(paymentRequests.id, r!.id));

    const pushed: string[] = [];
    const send: Sender = async (_sub, payload) => { pushed.push(JSON.parse(payload).title as string); };
    await runNotifications(db, send, now);
    expect(pushed.filter((t) => /treat|sent you/i.test(t))).toHaveLength(1);
    const [log] = await db.select().from(notificationLog).where(eq(notificationLog.subject, r!.id));
    expect(log?.outcome).toBe("sent");
    const [mark] = await db.select().from(workerState).where(eq(workerState.key, NOTIFY_WATERMARK_KEY));
    expect(mark!.at.getTime()).toBe(now.getTime());

    // The next run (and a repeat of the same run) sends nothing again.
    await runNotifications(db, send, new Date(now.getTime() + 60_000));
    await runNotifications(db, send, now);
    expect(pushed.filter((t) => /treat|sent you/i.test(t))).toHaveLength(1);
  });

  test("a run that fails part-way does not move the watermark, so the next run looks as far back", async () => {
    const before = new Date(Date.now() - 3 * DAY);
    await db.insert(workerState).values({ key: NOTIFY_WATERMARK_KEY, at: before }).onConflictDoUpdate({ target: workerState.key, set: { at: before } });
    const [u] = await db.insert(users).values({ handle: "maker_wm2", displayName: "M2", notifyPrefs: { off: [], quietHours: false, timeZone: "UTC" } }).returning({ id: users.id });
    await db.insert(pushSubscriptions).values({ userId: u!.id, endpoint: "https://fcm.googleapis.com/fcm/send/wm2", p256dh: "p", auth: "a" });
    await db.insert(paymentRequests).values({
      payeeUserId: u!.id, purpose: "tip", paymentHash: `0x${"cd".repeat(32)}`, invoiceAddress: "fibd1", assetId: "ckb", assetAmount: 1n,
      kind: "instant", status: "paid", expiresAt: new Date(Date.now() + HOUR), platformFee: 0n, idempotencyKey: "wm-2",
    });
    // Every read works; the first write after sending fails, as a dropped connection would.
    const broken = new Proxy(db, {
      get(target, key) {
        if (key === "update") return () => { throw new Error("database went away"); };
        const v = Reflect.get(target, key) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    await expect(runNotifications(broken, async () => undefined, new Date())).rejects.toThrow();
    const [mark] = await db.select().from(workerState).where(eq(workerState.key, NOTIFY_WATERMARK_KEY));
    expect(mark!.at.getTime()).toBe(before.getTime());
  });
});
