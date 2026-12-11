/**
 * The reconciler against a real PostgreSQL: group orders and requests settle by the money that was
 * actually committed to them, and a split share stays tied to its payment while that payment can
 * still land. The hub is a stand-in that answers per payment hash, as the real one does per tenant.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import pg from "pg";
import { auditLog, blocks, campaignParticipants, campaigns, paymentRequests, pockets, receipts, schema, splitPayouts, splitRules, users } from "@tsunagu/db";
import type { Gateway } from "@tsunagu/gateway";
import { createPayments, tokenCipher } from "../src/index.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_reconcile_${Date.now()}`;
let admin: pg.Pool, pool: pg.Pool, db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "../db/migrations" });
});
afterAll(async () => { await pool.end(); await admin.query(`DROP DATABASE ${NAME}`); await admin.end(); });

const tokens = tokenCipher("22".repeat(32));
let seq = 0;
const hash = () => `0x${(++seq).toString(16).padStart(64, "0")}`;

/** What the hub reports, per payment hash: the payee's invoice, the payer's payment, the delivery. */
interface HubState { invoice?: string; payment?: string; delivery?: string; fee?: string }
function hub() {
  const state = new Map<string, HubState>();
  const cancelled: string[] = [];
  const gateway = {
    tenant: async (method: string, params: Array<{ payment_hash: string }>) => {
      const s = state.get(params[0]!.payment_hash);
      if (method === "get_invoice") return s?.invoice ? { status: s.invoice } : null;
      if (method === "get_payment") return s?.payment ? { status: s.payment, ...(s.fee ? { fee: s.fee } : {}) } : null;
      if (method === "cancel_invoice") { cancelled.push(params[0]!.payment_hash); state.set(params[0]!.payment_hash, { ...s, invoice: "Cancelled" }); return null; }
      return null;
    },
    paymentDelivery: async (h: string) => (state.get(h)?.delivery ? { status: state.get(h)!.delivery } : null),
  } as unknown as Gateway;
  return { gateway, set: (h: string, s: HubState) => state.set(h, s), cancelled };
}

async function person(handle: string, opts: { away?: boolean } = {}) {
  const [u] = await db.insert(users).values({ handle, displayName: handle }).returning({ id: users.id });
  await db.insert(pockets).values({ userId: u!.id, rootSignerPubkey: `root-${handle}`, tenantId: `tenant-${handle}`, tokenCiphertext: tokens.encrypt(`token-${handle}`),
    lastSeenAt: opts.away ? new Date(Date.now() - 3_600_000) : new Date() });
  return u!.id;
}

async function order(creatorId: string, kind: "group_order" | "ask", targetCount: number | null) {
  const [b] = await db.insert(blocks).values({ userId: creatorId, type: kind, position: 0, status: "live", title: kind, currency: "CKB" }).returning({ id: blocks.id });
  const [c] = await db.insert(campaigns).values({ blockId: b!.id, kind, targetCount, unitPriceMinor: 500_000_000n, deadlineAt: new Date(Date.now() + 3 * 86_400_000), status: "open" })
    .returning({ id: campaigns.id });
  return { blockId: b!.id, campaignId: c!.id };
}

/** A fan's join: a hold request and their place, as the join route writes them. */
async function join(o: { blockId: string; campaignId: string }, creatorId: string, fanId: string) {
  const h = hash();
  const [r] = await db.insert(paymentRequests).values({
    payeeUserId: creatorId, payerUserId: fanId, blockId: o.blockId, purpose: "group_order", paymentHash: h, hashAlgorithm: "sha256", invoiceAddress: "fibd1test",
    assetId: "ckb", assetAmount: 495_000_000n, kind: "hold", holdDeadlineAt: new Date(Date.now() + 3 * 86_400_000), expiresAt: new Date(Date.now() + 3 * 86_400_000),
    platformFee: 5_000_000n, idempotencyKey: `join-${h}`,
  }).returning({ id: paymentRequests.id });
  await db.insert(campaignParticipants).values({ campaignId: o.campaignId, payerUserId: fanId, paymentRequestId: r!.id, status: "joining", pledge: {} });
  return { requestId: r!.id, hash: h };
}

const statusOf = async (campaignId: string) => (await db.select({ s: campaigns.status }).from(campaigns).where(eq(campaigns.id, campaignId)))[0]!.s;

describe("a join that never held money is not part of its order (final audit, 7 Dec)", () => {
  test("a fan whose first join failed and who joined again: the order completes, not partial", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("maker_a");
    const ana = await person("ana_a");
    const ben = await person("ben_a");
    const o = await order(creator, "group_order", 2);

    // Ana's first try: her payment failed before it reached the creator.
    const first = await join(o, creator, ana);
    h.set(first.hash, { payment: "Failed" });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("open");
    expect((await db.select().from(paymentRequests).where(eq(paymentRequests.id, first.requestId)))[0]).toMatchObject({ status: "failed", heldAt: null });

    // She joins again, and so does Ben: both held, the order fills.
    const again = await join(o, creator, ana);
    const benJoin = await join(o, creator, ben);
    h.set(again.hash, { invoice: "Received", payment: "Inflight" });
    h.set(benJoin.hash, { invoice: "Received", payment: "Inflight" });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("filled");
    expect((await db.select().from(paymentRequests).where(eq(paymentRequests.id, again.requestId)))[0]!.heldAt).not.toBeNull();

    // The creator confirms and both holds are taken.
    await db.update(campaigns).set({ confirmedAt: new Date() }).where(eq(campaigns.id, o.campaignId));
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("settling");
    h.set(again.hash, { invoice: "Paid", payment: "Success" });
    h.set(benJoin.hash, { invoice: "Paid", payment: "Success" });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("complete");
    expect(await statusOf(o.campaignId)).toBe("complete");
  });

  test("a join that waited for an away creator and went back does not make a settled order partial", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("maker_b");
    const [cia, dan, eve] = [await person("cia_b"), await person("dan_b"), await person("eve_b")];
    const o = await order(creator, "group_order", 2);
    const a = await join(o, creator, cia);
    const b = await join(o, creator, dan);
    const late = await join(o, creator, eve);
    h.set(a.hash, { invoice: "Received" });
    h.set(b.hash, { invoice: "Received" });
    h.set(late.hash, { payment: "Inflight", delivery: "deferred" });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("filled");
    await db.update(campaigns).set({ confirmedAt: new Date() }).where(eq(campaigns.id, o.campaignId));
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("settling");
    // Eve's payment was never delivered: the hub gave up and it went back to her.
    h.set(late.hash, { payment: "Failed", delivery: "failed" });
    h.set(a.hash, { invoice: "Paid" });
    h.set(b.hash, { invoice: "Paid" });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("complete");
    expect((await db.select().from(paymentRequests).where(eq(paymentRequests.id, late.requestId)))[0]).toMatchObject({ status: "refunded", heldAt: null });
  });

  test("a hold that was held and could not be taken still makes the order partial", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("maker_c");
    const [fay, gus] = [await person("fay_c"), await person("gus_c")];
    const o = await order(creator, "group_order", 2);
    const a = await join(o, creator, fay);
    const b = await join(o, creator, gus);
    h.set(a.hash, { invoice: "Received" });
    h.set(b.hash, { invoice: "Received" });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("filled");
    await db.update(campaigns).set({ confirmedAt: new Date() }).where(eq(campaigns.id, o.campaignId));
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("settling");
    h.set(a.hash, { invoice: "Paid" });
    h.set(b.hash, { invoice: "Cancelled" });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("partial");
  });

  test("a question whose first hold failed and was held again reads complete once answered", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("maker_d");
    const asker = await person("hal_d");
    const o = await order(creator, "ask", null);
    const first = await join(o, creator, asker);
    h.set(first.hash, { payment: "Failed" });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("open");
    const again = await join(o, creator, asker);
    h.set(again.hash, { invoice: "Received" });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("filled");
    // Answered: the oracle signs and the creator's pocket takes the hold.
    await db.update(campaigns).set({ confirmedAt: new Date() }).where(eq(campaigns.id, o.campaignId));
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("settling");
    h.set(again.hash, { invoice: "Paid" });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("complete");
  });
});

describe("an app's paid call is recorded like every other sale (final audit, 7 Dec)", () => {
  async function quote(label: string) {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person(`api_${label}`);
    const partner = await person(`partner_${label}`);
    const [b] = await db.insert(blocks).values({ userId: creator, type: "api_access", position: 0, status: "live", title: "Weather", currency: "CKB" }).returning({ id: blocks.id });
    await db.insert(splitRules).values({ userId: creator, blockId: b!.id, recipients: [{ user_id: partner, basis_points: 2500 }] });
    const ph = hash();
    // An app's quote has no payer in Tsunagu: it pays from its own Fiber node.
    const [r] = await db.insert(paymentRequests).values({
      payeeUserId: creator, blockId: b!.id, purpose: "api_call", paymentHash: ph, invoiceAddress: "fibd1test", assetId: "ckb", assetAmount: 9_900_000n,
      kind: "instant", expiresAt: new Date(Date.now() + 600_000), platformFee: 100_000n, idempotencyKey: `api:${ph}`,
    }).returning({ id: paymentRequests.id });
    return { payments, h, requestId: r!.id, hash: ph, partner };
  }

  test("a call proved by its preimage is served once, with its receipt and the collaborator's share", async () => {
    const q = await quote("a");
    expect(await q.payments.servePaidCall(q.requestId, q.hash)).toBe("serve");
    const [req] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, q.requestId));
    expect(req).toMatchObject({ status: "paid" });
    expect(req!.consumedAt).not.toBeNull();
    expect(req!.heldAt).not.toBeNull();
    const [receipt] = await db.select().from(receipts).where(eq(receipts.paymentRequestId, q.requestId));
    expect(receipt!.summary).toMatchObject({ amount: "9900000", purpose: "api_call" });
    const shares = await db.select().from(splitPayouts).where(eq(splitPayouts.sourceRequestId, q.requestId));
    expect(shares).toHaveLength(1);
    expect(shares[0]).toMatchObject({ recipientUserId: q.partner, basisPoints: 2500, assetAmount: 2_475_000n, status: "pending" });
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.subject, `payment_request:${q.requestId}`));
    expect(audit).toMatchObject({ actor: "api", after: { status: "paid" } });
    // The same proof again buys nothing more.
    expect(await q.payments.servePaidCall(q.requestId, q.hash)).toBe("used");
    expect(await db.select().from(splitPayouts).where(eq(splitPayouts.sourceRequestId, q.requestId))).toHaveLength(1);
  });

  test("the reconciler reaching it first changes nothing: still one receipt, one share, one call", async () => {
    const q = await quote("b");
    q.h.set(q.hash, { invoice: "Paid" });
    expect(await q.payments.reconcile(q.requestId)).toBe("paid");
    expect(await q.payments.servePaidCall(q.requestId, q.hash)).toBe("serve");
    expect(await q.payments.servePaidCall(q.requestId, q.hash)).toBe("used");
    expect(await db.select().from(receipts).where(eq(receipts.paymentRequestId, q.requestId))).toHaveLength(1);
    expect(await db.select().from(splitPayouts).where(eq(splitPayouts.sourceRequestId, q.requestId))).toHaveLength(1);
  });

  test("two calls with the same proof at once: exactly one is served", async () => {
    const q = await quote("c");
    const both = await Promise.all([q.payments.servePaidCall(q.requestId, q.hash), q.payments.servePaidCall(q.requestId, q.hash)]);
    expect(both.sort()).toEqual(["serve", "used"]);
  });

  test("a quote our record says can no longer land, or a proof for another payment, serves nothing", async () => {
    const q = await quote("d");
    expect(await q.payments.servePaidCall(q.requestId, hash())).toBe("unpaid");
    await db.update(paymentRequests).set({ status: "expired" }).where(eq(paymentRequests.id, q.requestId));
    expect(await q.payments.servePaidCall(q.requestId, q.hash)).toBe("unpaid");
    expect(await db.select().from(receipts).where(eq(receipts.paymentRequestId, q.requestId))).toHaveLength(0);
  });
});

describe("a split share stays tied to its payment while that payment can still land", () => {
  /** A paid sale with one collaborator's share, and the owner's payment that carries the share. */
  async function shareInFlight(label: string) {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const owner = await person(`own_${label}`);
    // The collaborator is away: her invoice is not read, so the share's payment waits at the hub.
    const collaborator = await person(`col_${label}`, { away: true });
    const sourceHash = hash();
    const [source] = await db.insert(paymentRequests).values({
      payeeUserId: owner, purpose: "tip", paymentHash: sourceHash, invoiceAddress: "fibd1test", assetId: "ckb", assetAmount: 990_000_000n, kind: "instant",
      status: "paid", expiresAt: new Date(Date.now() + 3_600_000), platformFee: 10_000_000n, idempotencyKey: `src-${sourceHash}`,
    }).returning({ id: paymentRequests.id });
    const shareHash = hash();
    const [share] = await db.insert(paymentRequests).values({
      payeeUserId: collaborator, payerUserId: owner, purpose: "split_payout", paymentHash: shareHash, invoiceAddress: "fibd1test", assetId: "ckb", assetAmount: 294_030_000n,
      kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: 2_970_000n, idempotencyKey: `share-${shareHash}`,
    }).returning({ id: paymentRequests.id });
    const [payout] = await db.insert(splitPayouts).values({ sourceRequestId: source!.id, recipientUserId: collaborator, basisPoints: 3000, assetAmount: 297_000_000n,
      paymentRequestId: share!.id, paymentHash: shareHash }).returning({ id: splitPayouts.id });
    const payoutRow = async () => (await db.select().from(splitPayouts).where(eq(splitPayouts.id, payout!.id)))[0]!;
    return { h, payments, shareId: share!.id, shareHash, payoutRow };
  }

  test("open, then waiting for the away collaborator: still tied to that payment, never sent again", async () => {
    const s = await shareInFlight("w1");
    s.h.set(s.shareHash, { payment: "Inflight", delivery: "deferred" });
    expect(await s.payments.reconcile(s.shareId)).toBe("waiting");
    expect(await s.payoutRow()).toMatchObject({ status: "pending", paymentRequestId: s.shareId, paymentHash: s.shareHash });
    // Read again while it still waits: nothing changes.
    expect(await s.payments.reconcile(s.shareId)).toBe("waiting");
    expect(await s.payoutRow()).toMatchObject({ status: "pending", paymentRequestId: s.shareId });
  });

  test("waiting, then held for her: still tied; then paid: the share is paid", async () => {
    const s = await shareInFlight("w2");
    s.h.set(s.shareHash, { payment: "Inflight", delivery: "deferred" });
    expect(await s.payments.reconcile(s.shareId)).toBe("waiting");
    // She comes back: her invoice is read as Received, then Paid.
    await db.update(pockets).set({ lastSeenAt: new Date() }).where(eq(pockets.rootSignerPubkey, "root-col_w2"));
    s.h.set(s.shareHash, { invoice: "Received", payment: "Inflight" });
    expect(await s.payments.reconcile(s.shareId)).toBe("held");
    expect(await s.payoutRow()).toMatchObject({ status: "pending", paymentRequestId: s.shareId });
    s.h.set(s.shareHash, { invoice: "Paid", payment: "Success" });
    expect(await s.payments.reconcile(s.shareId)).toBe("paid");
    expect(await s.payoutRow()).toMatchObject({ status: "paid", paymentRequestId: s.shareId });
  });

  test.each([
    ["went back after waiting (refunded)", { payment: "Failed", delivery: "failed" }, "refunded"],
    ["failed before it was delivered", { payment: "Failed" }, "failed"],
  ] as const)("released to be sent again only once it can no longer land: %s", async (_label, end, expected) => {
    const s = await shareInFlight(expected === "refunded" ? "r1" : "f1");
    if (expected === "refunded") {
      s.h.set(s.shareHash, { payment: "Inflight", delivery: "deferred" });
      expect(await s.payments.reconcile(s.shareId)).toBe("waiting");
      expect(await s.payoutRow()).toMatchObject({ paymentRequestId: s.shareId });
    }
    s.h.set(s.shareHash, end);
    expect(await s.payments.reconcile(s.shareId)).toBe(expected);
    expect(await s.payoutRow()).toMatchObject({ status: "pending", paymentRequestId: null, paymentHash: null });
  });

  test("released once its invoice expired unpaid", async () => {
    const s = await shareInFlight("e1");
    await db.update(pockets).set({ lastSeenAt: new Date() }).where(eq(pockets.rootSignerPubkey, "root-col_e1"));
    s.h.set(s.shareHash, { invoice: "Expired" });
    expect(await s.payments.reconcile(s.shareId)).toBe("expired");
    expect(await s.payoutRow()).toMatchObject({ status: "pending", paymentRequestId: null });
  });
});

describe("waiting money records when the hub gives it back", () => {
  test("the hub's own buffer deadline is stored while it waits, for the going-back-soon push", async () => {
    const h = hub();
    const deadline = Date.now() + 5 * 3_600_000;
    const gateway = { ...h.gateway, paymentDelivery: async () => ({ status: "deferred", buffer_deadline: `0x${deadline.toString(16)}` }) } as unknown as Gateway;
    const payments = createPayments({ db, gateway, tokens });
    const creator = await person("away_x", { away: true });
    const fan = await person("fan_x");
    const ph = hash();
    const [r] = await db.insert(paymentRequests).values({
      payeeUserId: creator, payerUserId: fan, purpose: "tip", paymentHash: ph, invoiceAddress: "fibd1test", assetId: "ckb", assetAmount: 495_000_000n,
      kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: 5_000_000n, idempotencyKey: `tip-${ph}`,
    }).returning({ id: paymentRequests.id });
    h.set(ph, { payment: "Inflight", delivery: "deferred" });
    expect(await payments.reconcile(r!.id)).toBe("waiting");
    const [row] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, r!.id));
    expect(row!.lockExpiresAt?.getTime()).toBe(deadline);
  });
});

describe("the reconciler does not keep away pockets awake (QA area F, finding 9)", () => {
  test("an away payer's side is read once per window, and their runtime is put back to sleep straight after", async () => {
    const h = hub();
    const woken: string[] = [];
    const evicted: string[] = [];
    const gateway = {
      ...h.gateway,
      tenant: async (method: string, params: Array<{ payment_hash: string }>, token: string) => { woken.push(token); return (h.gateway.tenant as (m: string, p: unknown[], t: string) => Promise<unknown>)(method, params, token); },
      evictTenant: async (tenantId: string) => { evicted.push(tenantId); return null; },
    } as unknown as Gateway;
    const payments = createPayments({ db, gateway, tokens });
    const creator = await person("maker_f9a", { away: true });
    const fan = await person("fan_f9a", { away: true });
    const o = await order(creator, "group_order", 3);
    const j = await join(o, creator, fan);
    await db.update(paymentRequests).set({ status: "held" }).where(eq(paymentRequests.id, j.requestId));
    h.set(j.hash, { payment: "Inflight" });
    for (let i = 0; i < 4; i++) await payments.reconcileOpen({ all: false });
    // Four passes, one read of the away fan's side, and her runtime put back to sleep after it.
    expect(woken.filter((t) => t === "token-fan_f9a")).toHaveLength(1);
    expect(evicted).toContain("tenant-fan_f9a");
    // The away creator's side is never read (her invoice read would wake her too).
    expect(woken).not.toContain("token-maker_f9a");
    const [fanPocket] = await db.select().from(pockets).where(eq(pockets.tenantId, "tenant-fan_f9a"));
    expect(fanPocket!.tenantEvictedAt).not.toBeNull();
  });

  test("a payer whose pocket is open is read on every pass and left awake", async () => {
    const h = hub();
    const evicted: string[] = [];
    let reads = 0;
    const gateway = {
      ...h.gateway,
      tenant: async (method: string, params: Array<{ payment_hash: string }>, token: string) => { if (token === "token-fan_f9b") reads++; return (h.gateway.tenant as (m: string, p: unknown[], t: string) => Promise<unknown>)(method, params, token); },
      evictTenant: async (tenantId: string) => { evicted.push(tenantId); return null; },
    } as unknown as Gateway;
    const payments = createPayments({ db, gateway, tokens });
    const creator = await person("maker_f9b");
    const fan = await person("fan_f9b");
    const o = await order(creator, "group_order", 3);
    const j = await join(o, creator, fan);
    h.set(j.hash, { invoice: "Open" });
    await payments.reconcile(j.requestId);
    await payments.reconcile(j.requestId);
    expect(reads).toBe(2);
    expect(evicted).not.toContain("tenant-fan_f9b");
  });
});

describe("a join whose payment never left the fan's pocket can be given up (final audit, 7 Dec)", () => {
  const place = async (requestId: string) => (await db.select({ s: campaignParticipants.status }).from(campaignParticipants).where(eq(campaignParticipants.paymentRequestId, requestId)))[0]!.s;

  test("nothing was sent: the creator's invoice is cancelled first, the place is freed, the order counts 0", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("maker_x");
    const fan = await person("fan_ax");
    const o = await order(creator, "group_order", 2);
    const j = await join(o, creator, fan);
    h.set(j.hash, { invoice: "Open" });
    expect(await payments.abandonJoin(j.requestId, fan)).toBe("failed");
    expect(h.cancelled).toEqual([j.hash]);
    expect(await place(j.requestId)).toBe("failed");
    expect((await db.select().from(paymentRequests).where(eq(paymentRequests.id, j.requestId)))[0]).toMatchObject({ status: "failed", heldAt: null });
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("open");
  });

  test("a payment the hub already reports failed frees the place without touching the invoice", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("maker_y");
    const fan = await person("fan_y");
    const o = await order(creator, "group_order", 2);
    const j = await join(o, creator, fan);
    h.set(j.hash, { payment: "Failed" });
    expect(await payments.abandonJoin(j.requestId, fan)).toBe("failed");
    expect(h.cancelled).toEqual([]);
    expect(await place(j.requestId)).toBe("failed");
  });

  test("a payment on its way, or already held, is never given up", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("maker_z");
    const fan = await person("fan_z");
    const o = await order(creator, "group_order", 2);
    const moving = await join(o, creator, fan);
    h.set(moving.hash, { payment: "Inflight", invoice: "Open" });
    expect(await payments.abandonJoin(moving.requestId, fan)).toBe("open");
    expect(await place(moving.requestId)).toBe("joining");
    h.set(moving.hash, { payment: "Inflight", invoice: "Received" });
    expect(await payments.abandonJoin(moving.requestId, fan)).toBe("held");
    expect(h.cancelled).toEqual([]);
  });

  test("a checkout nobody paid is given up by the server's sweep, invoice cancelled first; an unread invoice keeps it (QA area C, finding 3)", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("maker_shop");
    const buyer = await person("buyer_shop");
    const checkout = async () => {
      const ph = hash();
      const [r] = await db.insert(paymentRequests).values({
        payeeUserId: creator, payerUserId: buyer, purpose: "shop_item", paymentHash: ph, invoiceAddress: "fibd1test", assetId: "ckb", assetAmount: 495_000_000n,
        kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: 5_000_000n, idempotencyKey: `shop-${ph}`,
      }).returning({ id: paymentRequests.id });
      return { id: r!.id, hash: ph };
    };
    const walkedAway = await checkout();
    h.set(walkedAway.hash, { invoice: "Open" });
    expect(await payments.abandonUnpaid(walkedAway.id)).toBe("failed");
    expect(h.cancelled).toEqual([walkedAway.hash]);
    const unread = await checkout();
    h.set(unread.hash, {});
    expect(await payments.abandonUnpaid(unread.id)).toBe("open");
    const paying = await checkout();
    h.set(paying.hash, { payment: "Inflight", invoice: "Open" });
    expect(await payments.abandonUnpaid(paying.id)).toBe("open");
    expect(await payments.abandonUnpaid(walkedAway.id, creator)).toBe("not_yours");
    expect(h.cancelled).toEqual([walkedAway.hash]);
  });

  test("only the fan who joined can give the place up", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("maker_w");
    const fan = await person("fan_w");
    const other = await person("other_w");
    const o = await order(creator, "group_order", 2);
    const j = await join(o, creator, fan);
    h.set(j.hash, { invoice: "Open" });
    expect(await payments.abandonJoin(j.requestId, other)).toBe("not_yours");
    expect(await place(j.requestId)).toBe("joining");
  });
});

describe("what the payer really paid in fees (audit 05, P3-4)", () => {
  test("a payment that lands records the routing fee the payer's own record shows, on the request and its receipt", async () => {
    const maker = await person("fee_maker"), fan = await person("fee_fan");
    const { gateway, set } = hub();
    const payments = createPayments({ db, gateway, tokens });
    const h = hash();
    const [r] = await db.insert(paymentRequests).values({
      payeeUserId: maker, payerUserId: fan, purpose: "tip", paymentHash: h, invoiceAddress: "fibd1test", assetId: "ckb", assetAmount: 990_000_000n,
      kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: 10_000_000n, idempotencyKey: `fee-${h}`,
    }).returning({ id: paymentRequests.id });
    // The hub charged 9.9 CKB less a shannon, not the 10 CKB estimated when the request was made.
    set(h, { invoice: "Paid", payment: "Success", fee: `0x${(9_999_999n).toString(16)}` });
    expect(await payments.reconcile(r!.id)).toBe("paid");
    const [row] = await db.select({ fee: paymentRequests.platformFee }).from(paymentRequests).where(eq(paymentRequests.id, r!.id));
    expect(row!.fee).toBe(9_999_999n);
    const [receipt] = await db.select({ summary: receipts.summary }).from(receipts).where(eq(receipts.paymentRequestId, r!.id));
    expect((receipt!.summary as { fee: string }).fee).toBe("9999999");
  });
  test("with no fee in the payer's record, the estimate stays", async () => {
    const maker = await person("fee_maker2"), fan = await person("fee_fan2");
    const { gateway, set } = hub();
    const payments = createPayments({ db, gateway, tokens });
    const h = hash();
    const [r] = await db.insert(paymentRequests).values({
      payeeUserId: maker, payerUserId: fan, purpose: "tip", paymentHash: h, invoiceAddress: "fibd1test", assetId: "ckb", assetAmount: 990_000_000n,
      kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: 10_000_000n, idempotencyKey: `fee-${h}`,
    }).returning({ id: paymentRequests.id });
    set(h, { invoice: "Paid", payment: "Success" });
    expect(await payments.reconcile(r!.id)).toBe("paid");
    expect((await db.select({ fee: paymentRequests.platformFee }).from(paymentRequests).where(eq(paymentRequests.id, r!.id)))[0]!.fee).toBe(10_000_000n);
  });
});

describe("an order moves through every state its facts allow in one reconcile", () => {
  test("closed early with nobody in it: open goes straight to refunded, so the page refreshed after closing shows it", async () => {
    const maker = await person("chain_maker");
    const { gateway } = hub();
    const payments = createPayments({ db, gateway, tokens });
    const o = await order(maker, "group_order", 4);
    await db.update(campaigns).set({ closedReason: "closed_early" }).where(eq(campaigns.id, o.campaignId));
    expect(await payments.reconcileCampaign(o.campaignId)).toBe("refunded");
    expect(await statusOf(o.campaignId)).toBe("refunded");
    const moves = await db.select({ before: auditLog.before, after: auditLog.after }).from(auditLog).where(eq(auditLog.subject, `campaign:${o.campaignId}`));
    expect(moves).toEqual([{ before: { status: "open" }, after: { status: "refunded" } }]);
  });
});
