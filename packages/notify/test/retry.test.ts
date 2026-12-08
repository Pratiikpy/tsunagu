/**
 * QA area F, against a real PostgreSQL: a push that failed once is sent again (finding 1); a fan's
 * hold that waits for an away creator is pushed (finding 2); amounts name what the fan sent
 * (finding 7); a muted push is dropped, not delivered on unmuting (finding 8); the daily supporters
 * push counts her own yesterday and opens her wall (findings 4, 13); keys that can't encrypt are
 * refused and a subscription carrying them is removed at once (E3).
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { and, eq } from "drizzle-orm";
import pg from "pg";
import { asks, blocks, campaigns, messages, notificationLog, paymentRequests, pushSubscriptions, schema, users } from "@tsunagu/db";
import { classifySendFailure, dueNotifications, MAX_PUSH_ATTEMPTS, retryDelayMs, runNotifications, subscriptionKeysProblem, type Sender } from "../src/index.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_notify_retry_${Date.now()}`;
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
const hash = () => `0x${(++seq).toString(16).padStart(64, "0")}`;
const HOUR = 3_600_000;
const MIN = 60_000;
// A real P-256 point's length and prefix, and a 16-byte secret (RFC 8291).
const P256 = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url");
const AUTH = Buffer.alloc(16, 9).toString("base64url");

async function person(handle: string, prefs: unknown = { off: [], quietHours: false, timeZone: "UTC" }) {
  const [u] = await db.insert(users).values({ handle, displayName: handle, notifyPrefs: prefs }).returning({ id: users.id });
  await db.insert(pushSubscriptions).values({ userId: u!.id, endpoint: `https://push.example/${handle}`, p256dh: P256, auth: AUTH });
  return u!.id;
}

async function payment(v: { payee: string; payer: string; purpose: string; status: "paid" | "waiting"; kind?: "instant" | "hold"; blockId?: string; at?: Date }) {
  const h = hash();
  const [r] = await db.insert(paymentRequests).values({
    payeeUserId: v.payee, payerUserId: v.payer, purpose: v.purpose, paymentHash: h, invoiceAddress: "fibd1test", assetId: "ckb", assetAmount: 495_000_000n,
    kind: v.kind ?? "instant", status: v.status, expiresAt: new Date(Date.now() + HOUR), platformFee: 5_000_000n, idempotencyKey: `k-${h}`, blockId: v.blockId ?? null,
    ...(v.kind === "hold" ? { holdDeadlineAt: new Date(Date.now() + 3 * 24 * HOUR) } : {}), ...(v.at ? { updatedAt: v.at, createdAt: v.at } : {}),
  }).returning({ id: paymentRequests.id });
  return r!.id;
}

const logRow = async (subject: string, kind: string) => (await db.select().from(notificationLog).where(and(eq(notificationLog.subject, subject), eq(notificationLog.kind, kind))))[0];

describe("a push no device took is tried again", () => {
  test("the push service fails once with 500: the treat is pushed again after the backoff, once", async () => {
    const maker = await person("maker_r");
    const fan = await person("fan_r");
    const treat = await payment({ payee: maker, payer: fan, purpose: "tip", status: "paid" });
    const titles: string[] = [];
    let down = true;
    const sender: Sender = async (_s, payload) => {
      if (down) throw Object.assign(new Error("push service answered 500"), { statusCode: 500 });
      titles.push((JSON.parse(payload) as { title: string }).title);
    };
    const t0 = new Date();
    const first = await runNotifications(db, sender, t0);
    expect(first.retrying).toBe(1);
    expect(await logRow(treat, "sale.new")).toMatchObject({ outcome: "retry", attempts: 1, delivered: 0 });
    down = false;
    // Too early: the backoff has not passed.
    await runNotifications(db, sender, new Date(t0.getTime() + 30_000));
    expect(titles).toEqual([]);
    await runNotifications(db, sender, new Date(t0.getTime() + retryDelayMs(1) + 1_000));
    expect(titles).toEqual(["fan_r sent you a 5 CKB treat"]);
    expect(await logRow(treat, "sale.new")).toMatchObject({ outcome: "sent", attempts: 2, delivered: 1 });
    await runNotifications(db, sender, new Date(t0.getTime() + 10 * MIN));
    expect(titles).toHaveLength(1);
  });

  test("it stops after MAX_PUSH_ATTEMPTS, and a refusal that will never pass (403) is not retried", async () => {
    const maker = await person("maker_r2");
    const fan = await person("fan_r2");
    const treat = await payment({ payee: maker, payer: fan, purpose: "tip", status: "paid" });
    let tries = 0;
    const failing: Sender = async () => { tries++; throw new TypeError("fetch failed"); };
    let t = new Date();
    for (let i = 0; i < MAX_PUSH_ATTEMPTS + 3; i++) {
      await runNotifications(db, failing, t);
      t = new Date(t.getTime() + 31 * MIN);
    }
    // Each run also tries the fan's own subscription for nothing: only the maker's treat is due.
    expect(tries).toBe(MAX_PUSH_ATTEMPTS);
    expect(await logRow(treat, "sale.new")).toMatchObject({ outcome: "failed", attempts: MAX_PUSH_ATTEMPTS });

    const maker3 = await person("maker_r3");
    const treat3 = await payment({ payee: maker3, payer: fan, purpose: "tip", status: "paid" });
    const refusing: Sender = async () => { throw Object.assign(new Error("forbidden"), { statusCode: 403 }); };
    await runNotifications(db, refusing, new Date());
    expect(await logRow(treat3, "sale.new")).toMatchObject({ outcome: "failed", attempts: 1 });
  });

  test("two workers retaking the same retry: only one sends it", async () => {
    const maker = await person("maker_r4");
    const fan = await person("fan_r4");
    const treat = await payment({ payee: maker, payer: fan, purpose: "tip", status: "paid" });
    const t0 = new Date();
    await runNotifications(db, async () => { throw Object.assign(new Error("503"), { statusCode: 503 }); }, t0);
    const titles: string[] = [];
    const ok: Sender = async (_s, payload) => { titles.push((JSON.parse(payload) as { title: string }).title); };
    const later = new Date(t0.getTime() + 2 * MIN);
    await Promise.all([runNotifications(db, ok, later), runNotifications(db, ok, later)]);
    expect(titles.filter((x) => x === "fan_r4 sent you a 5 CKB treat")).toHaveLength(1);
    expect(await logRow(treat, "sale.new")).toMatchObject({ outcome: "sent" });
  });
});

describe("every kind of waiting money is pushed", () => {
  test("a fan's place in a group order that waits for the away creator, and a question, each get a waiting push", async () => {
    const maker = await person("maker_h");
    const fan = await person("fan_h");
    const [orderBlock] = await db.insert(blocks).values({ userId: maker, type: "group_order", position: 0, status: "live", title: "Area F badge", currency: "CKB" }).returning({ id: blocks.id });
    const join = await payment({ payee: maker, payer: fan, purpose: "group_order", status: "waiting", kind: "hold", blockId: orderBlock!.id });
    const [askBlock] = await db.insert(blocks).values({ userId: maker, type: "ask", position: 1, status: "live", title: "Ask me", currency: "CKB" }).returning({ id: blocks.id });
    const question = await payment({ payee: maker, payer: fan, purpose: "ask", status: "waiting", kind: "hold", blockId: askBlock!.id });
    const [c] = await db.insert(campaigns).values({ blockId: askBlock!.id, kind: "ask", unitPriceMinor: 500_000_000n, deadlineAt: new Date(Date.now() + 3 * 24 * HOUR), status: "open" }).returning({ id: campaigns.id });
    await db.insert(asks).values({ blockId: askBlock!.id, payerUserId: fan, campaignId: c!.id, question: "Hi?", answerDeadlineAt: new Date(Date.now() + 3 * 24 * HOUR), paymentRequestId: question });
    const waiting = (await dueNotifications(db, new Date())).filter((d) => d.kind === "payment.waiting");
    expect(waiting.find((d) => d.subject === join)).toMatchObject({ userId: maker, message: {
      title: "fan_h held 5 CKB to join Area F badge while you were away", url: "/money/waiting", tag: "waiting" } });
    expect(waiting.find((d) => d.subject === join)!.message.body).toContain("4.95 CKB to you");
    expect(waiting.find((d) => d.subject === question)?.message.title).toBe("fan_h held 5 CKB for a question while you were away");
  });
});

describe("a muted push is dropped, not kept for later", () => {
  test("sales off when the treat lands, then on again: that treat is never pushed", async () => {
    const maker = await person("maker_m", { off: ["sales"], quietHours: false, timeZone: "UTC" });
    const fan = await person("fan_m");
    const treat = await payment({ payee: maker, payer: fan, purpose: "tip", status: "paid" });
    const titles: string[] = [];
    const sender: Sender = async (_s, payload) => { titles.push((JSON.parse(payload) as { title: string }).title); };
    const t0 = new Date();
    expect((await runNotifications(db, sender, t0)).muted).toBeGreaterThanOrEqual(1);
    await db.update(users).set({ notifyPrefs: { off: [], quietHours: false, timeZone: "UTC" } }).where(eq(users.id, maker));
    await runNotifications(db, sender, new Date(t0.getTime() + 3 * MIN));
    expect(titles).not.toContain("fan_m sent you a 5 CKB treat");
    expect(await logRow(treat, "sale.new")).toMatchObject({ outcome: "muted", delivered: 0 });
  });
});

describe("the daily supporters push", () => {
  test("counts notes from her own yesterday in Tokyo and opens her thank-you wall", async () => {
    const maker = await person("maker_t", { off: [], quietHours: false, timeZone: "Asia/Tokyo" });
    const fan = await person("fan_t");
    // 9 Dec 08:00 in Tokyo; her yesterday is 8 Dec there (7 Dec 15:00 to 8 Dec 15:00 UTC).
    const now = new Date("2026-12-08T23:00:00Z");
    const inside = await payment({ payee: maker, payer: fan, purpose: "tip", status: "paid", at: new Date("2026-12-07T16:00:00Z") });
    const before = await payment({ payee: maker, payer: fan, purpose: "tip", status: "paid", at: new Date("2026-12-07T14:00:00Z") });
    for (const id of [inside, before]) await db.insert(messages).values({ paymentRequestId: id, body: "thanks", public: true });
    const daily = (await dueNotifications(db, now)).find((d) => d.kind === "supporters.daily" && d.userId === maker);
    expect(daily).toMatchObject({ subject: "2026-12-08", message: { title: "1 supporter left you a note yesterday", url: "/maker_t/wall" } });
  });
});

describe("push keys", () => {
  test("only a 65-byte P-256 point and a 16-byte secret are accepted; keys that can't encrypt mean the subscription is gone", () => {
    expect(subscriptionKeysProblem({ p256dh: P256, auth: AUTH })).toBeNull();
    expect(subscriptionKeysProblem({ p256dh: "A".repeat(40), auth: AUTH })).not.toBeNull();
    expect(subscriptionKeysProblem({ p256dh: P256, auth: "short" })).not.toBeNull();
    expect(classifySendFailure(Object.assign(new Error("p256dh value should be 65 bytes long"), { keysInvalid: true }))).toBe("gone");
    expect(classifySendFailure({ statusCode: 410 })).toBe("gone");
    expect(classifySendFailure({ statusCode: 413 })).toBe("refused");
    expect(classifySendFailure({ statusCode: 500 })).toBe("transient");
    expect(classifySendFailure({ statusCode: 429 })).toBe("transient");
    expect(classifySendFailure(new TypeError("fetch failed"))).toBe("transient");
  });
});
