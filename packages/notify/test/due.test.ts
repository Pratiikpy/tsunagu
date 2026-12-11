/**
 * What gets pushed, against a real PostgreSQL: money landing (treats, shop orders, paid bills),
 * waiting money about to go back, requests and full orders due within a day; and each person's
 * choices in Settings (a group turned off, quiet hours in their own time zone).
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { and, eq } from "drizzle-orm";
import pg from "pg";
import { asks, blocks, campaigns, invoices, notificationLog, paymentRequests, pockets, pushSubscriptions, receipts, schema, users } from "@tsunagu/db";
import { dueNotifications, runNotifications, type Sender } from "../src/index.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_notify_due_${Date.now()}`;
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

async function person(handle: string, prefs: unknown = null) {
  const [u] = await db.insert(users).values({ handle, displayName: handle, notifyPrefs: prefs }).returning({ id: users.id });
  return u!.id;
}

async function payment(v: { payee: string; payer?: string | null; purpose: string; status: "paid" | "waiting" | "open"; kind?: "instant" | "hold"; blockId?: string; createdAt?: Date; lockExpiresAt?: Date; receipt?: boolean }) {
  const h = hash();
  const [r] = await db.insert(paymentRequests).values({
    payeeUserId: v.payee, payerUserId: v.payer ?? null, purpose: v.purpose, paymentHash: h, invoiceAddress: "fibd1test", assetId: "ckb", assetAmount: 495_000_000n,
    kind: v.kind ?? "instant", status: v.status, expiresAt: new Date(Date.now() + HOUR), platformFee: 5_000_000n, idempotencyKey: `k-${h}`, blockId: v.blockId ?? null,
    ...(v.kind === "hold" ? { holdDeadlineAt: new Date(Date.now() + 3 * 24 * HOUR) } : {}),
    ...(v.createdAt ? { createdAt: v.createdAt } : {}), ...(v.lockExpiresAt ? { lockExpiresAt: v.lockExpiresAt } : {}),
  }).returning({ id: paymentRequests.id });
  if (v.receipt) await db.insert(receipts).values({ paymentRequestId: r!.id, publicSlug: `slug${seq}`, payerLabel: "x", payeeHandle: "y", summary: {} });
  return r!.id;
}

async function block(userId: string, type: "shop_item" | "ask" | "group_order", title: string) {
  const [b] = await db.insert(blocks).values({ userId, type, position: 0, status: "live", title, currency: "CKB" }).returning({ id: blocks.id });
  return b!.id;
}

describe("money landing is pushed to the person it landed for", () => {
  test("a treat, a shop order and a paid bill each get their own words and link; chapters and app requests don't", async () => {
    const now = new Date();
    const maker = await person("maker_s");
    const fan = await person("fan_s");
    const treat = await payment({ payee: maker, payer: fan, purpose: "tip", status: "paid", receipt: true });
    const shopBlock = await block(maker, "shop_item", "Washi tape set");
    const order = await payment({ payee: maker, payer: fan, purpose: "shop_item", status: "paid", blockId: shopBlock });
    const bill = await payment({ payee: maker, payer: fan, purpose: "invoice", status: "paid" });
    const [inv] = await db.insert(invoices).values({ issuerUserId: maker, number: 1, slug: "s".repeat(20), clientLabel: "Brand", title: "Logo work", lines: [], total: 500_000_000n,
      dueAt: new Date(Date.now() + 7 * 24 * HOUR), paymentRequestId: bill }).returning({ id: invoices.id });
    const chapter = await payment({ payee: maker, payer: fan, purpose: "metered", status: "paid" });
    const app = await payment({ payee: maker, purpose: "api_call", status: "paid" });
    const unpaid = await payment({ payee: maker, payer: fan, purpose: "tip", status: "open" });

    const sales = (await dueNotifications(db, now)).filter((d) => d.kind === "sale.new");
    const of = (id: string) => sales.find((d) => d.subject === id);
    const [treatReceipt] = await db.select({ slug: receipts.publicSlug }).from(receipts).where(eq(receipts.paymentRequestId, treat));
    expect(of(treat)).toMatchObject({ userId: maker, message: { title: "fan_s sent you a 5 CKB treat", url: `/r/${treatReceipt!.slug}` } });
    expect(of(order)?.message).toMatchObject({ title: "New order: Washi tape set from fan_s", url: "/home/shop-orders" });
    expect(of(bill)?.message).toMatchObject({ title: "fan_s paid your bill: Logo work", url: `/home/invoices/${inv!.id}` });
    for (const id of [chapter, app, unpaid]) expect(of(id)).toBeUndefined();
  });
});

describe("waiting money about to go back", () => {
  test("warned in its last 2 hours, or its last quarter when the hub keeps it under 8 hours", async () => {
    const now = new Date();
    const maker = await person("maker_w");
    const fan = await person("fan_w");
    const week = new Date(now.getTime() - 6 * 24 * HOUR);
    const soon = await payment({ payee: maker, payer: fan, purpose: "tip", status: "waiting", createdAt: week, lockExpiresAt: new Date(now.getTime() + HOUR) });
    const later = await payment({ payee: maker, payer: fan, purpose: "tip", status: "waiting", createdAt: week, lockExpiresAt: new Date(now.getTime() + 3 * HOUR) });
    // A one-hour window (the dev hub's) warns in its last 15 minutes.
    const shortSoon = await payment({ payee: maker, payer: fan, purpose: "tip", status: "waiting", createdAt: new Date(now.getTime() - 50 * 60_000), lockExpiresAt: new Date(now.getTime() + 10 * 60_000) });
    const shortLater = await payment({ payee: maker, payer: fan, purpose: "tip", status: "waiting", createdAt: new Date(now.getTime() - 30 * 60_000), lockExpiresAt: new Date(now.getTime() + 30 * 60_000) });
    const unknown = await payment({ payee: maker, payer: fan, purpose: "tip", status: "waiting", createdAt: week });

    const expiring = (await dueNotifications(db, now)).filter((d) => d.kind === "payment.expiring").map((d) => d.subject);
    expect(expiring).toContain(soon);
    expect(expiring).toContain(shortSoon);
    for (const id of [later, shortLater, unknown]) expect(expiring).not.toContain(id);
    const msg = (await dueNotifications(db, now)).find((d) => d.subject === soon && d.kind === "payment.expiring")!.message;
    expect(msg).toMatchObject({ title: "fan_w's 5 CKB goes back in about 60 minutes", url: "/money/waiting", tag: "waiting" });
  });
});

describe("deadlines within a day", () => {
  test("a held request still to deliver, and a full order still to confirm", async () => {
    const now = new Date();
    const maker = await person("maker_d");
    const asker = await person("asker_d");
    const askBlock = await block(maker, "ask", "Questions");
    const [held] = await db.insert(campaigns).values({ blockId: askBlock, kind: "ask", unitPriceMinor: 500_000_000n, deadlineAt: new Date(now.getTime() + 5 * HOUR), status: "filled" }).returning({ id: campaigns.id });
    const [q] = await db.insert(asks).values({ blockId: askBlock, payerUserId: asker, campaignId: held!.id, kind: "commission", question: "A badge", answerDeadlineAt: new Date(now.getTime() + 5 * HOUR) }).returning({ id: asks.id });
    const [far] = await db.insert(campaigns).values({ blockId: askBlock, kind: "ask", unitPriceMinor: 500_000_000n, deadlineAt: new Date(now.getTime() + 3 * 24 * HOUR), status: "filled" }).returning({ id: campaigns.id });
    const [qFar] = await db.insert(asks).values({ blockId: askBlock, payerUserId: asker, campaignId: far!.id, question: "Later", answerDeadlineAt: new Date(now.getTime() + 3 * 24 * HOUR) }).returning({ id: asks.id });
    const orderBlock = await block(maker, "group_order", "Pins");
    const [full] = await db.insert(campaigns).values({ blockId: orderBlock, kind: "group_order", targetCount: 2, unitPriceMinor: 500_000_000n, deadlineAt: new Date(now.getTime() + 6 * HOUR), status: "filled" }).returning({ id: campaigns.id });

    const due = await dueNotifications(db, now);
    expect(due.find((d) => d.subject === `${q!.id}:closing`)).toMatchObject({ userId: maker, kind: "request.closing",
      message: { title: "asker_d's commission closes in about 5 hours", body: "Deliver it before then, or the money goes back.", url: `/asks/${q!.id}` } });
    expect(due.find((d) => d.subject === `${qFar!.id}:closing`)).toBeUndefined();
    expect(due.find((d) => d.subject === `${full!.id}:closing`)).toMatchObject({ kind: "order.closing", message: { title: "Pins is full: confirm within 6 h" } });
  });
});

describe("each person's choices decide what is sent", () => {
  test("sales turned off are never sent; quiet hours in their own zone hold a sale but not money about to go back", async () => {
    // 00:30 in Manila (16:30 UTC): inside quiet hours there, the afternoon in UTC.
    const night = new Date("2026-12-06T16:30:00Z");
    const sent: string[] = [];
    const sender: Sender = async (_s, payload) => { sent.push((JSON.parse(payload) as { title: string }).title); };
    const manila = await person("manila_q", { off: [], quietHours: true, timeZone: "Asia/Manila" });
    const quiet = await person("noisales_q", { off: ["sales"], quietHours: false, timeZone: "UTC" });
    const fan = await person("fan_q");
    for (const u of [manila, quiet]) await db.insert(pushSubscriptions).values({ userId: u, endpoint: `https://push.example/${u}`, p256dh: "k", auth: "a" });
    const recent = new Date(night.getTime() - 60_000);
    const sale = await payment({ payee: manila, payer: fan, purpose: "tip", status: "paid" });
    await db.update(paymentRequests).set({ updatedAt: recent }).where(eq(paymentRequests.id, sale));
    const muted = await payment({ payee: quiet, payer: fan, purpose: "tip", status: "paid" });
    await db.update(paymentRequests).set({ updatedAt: recent }).where(eq(paymentRequests.id, muted));
    const goingBack = await payment({ payee: manila, payer: fan, purpose: "tip", status: "waiting", createdAt: new Date(night.getTime() - 6 * 24 * HOUR), lockExpiresAt: new Date(night.getTime() + HOUR) });

    await runNotifications(db, sender, night);
    const outcomes = async (id: string, kind = "sale.new") => (await db.select().from(notificationLog).where(and(eq(notificationLog.subject, id), eq(notificationLog.kind, kind)))).map((r) => r.outcome);
    expect(await outcomes(muted)).toEqual(["muted"]);
    expect(await outcomes(sale)).toEqual([]); // held for the morning, not dropped
    expect(sent).toContain("fan_q's 5 CKB goes back in about 60 minutes");
    expect(await outcomes(goingBack, "payment.expiring")).toEqual(["sent"]);
    // 07:30 in Manila: the held sale goes out.
    await runNotifications(db, sender, new Date("2026-12-06T23:30:00Z"));
    expect(sent).toContain("fan_q sent you a 5 CKB treat");
    expect(await outcomes(sale)).toEqual(["sent"]);
    expect(await outcomes(muted)).toEqual(["muted"]);
    expect(sent.filter((t) => t === "fan_q sent you a 5 CKB treat")).toHaveLength(1);
  });
});

describe("a pocket whose sign-in lapses soon is reminded to open (audit 09 P1-6)", () => {
  test("within a week of expiry, once per token; not earlier, not after, not for a closed pocket", async () => {
    const now = new Date();
    const soon = await person("signin_soon");
    const later = await person("signin_later");
    const gone = await person("signin_gone");
    const lapsed = await person("signin_lapsed");
    const pocket = async (userId: string, days: number, status: "active" | "closed" = "active") => {
      const [p] = await db.insert(pockets).values({ userId, role: "main", rootSignerPubkey: `02${userId.replace(/-/g, "")}`, tenantId: `t-${userId}`, tokenExpiresAt: new Date(now.getTime() + days * 24 * HOUR), status })
        .returning({ id: pockets.id });
      return p!.id;
    };
    const soonId = await pocket(soon, 3);
    await pocket(later, 20);
    await pocket(gone, 3, "closed");
    await pocket(lapsed, -1);
    const due = (await dueNotifications(db, now)).filter((d) => d.kind === "pocket.signin");
    expect(due.map((d) => d.userId)).toEqual([soon]);
    expect(due[0]?.subject).toMatch(new RegExp(`^${soonId}:`));
    expect(due[0]?.message.url).toBe("/pocket");
  });
});
