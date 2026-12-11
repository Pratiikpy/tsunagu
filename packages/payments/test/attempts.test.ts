/**
 * Payment attempts against a real PostgreSQL (audit 05, P1-1, P1-2, P1-3, P1-5): a charge never
 * leaves an invoice at the hub for a request that was rolled back, a spoiled hash is retired and the
 * next one taken, the per-creator cap on held payments holds for every kind of order, and a payment
 * that lands on an earlier attempt (or on a voided bill) is applied to what it paid for.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import pg from "pg";
import { MAX_OPEN_HOLDS_PER_CREATOR } from "@tsunagu/core";
import { blocks, campaigns, hashPool, invoices, memberships, paymentRequests, pockets, receipts, schema, splitPayouts, users } from "@tsunagu/db";
import { HubError, type Gateway } from "@tsunagu/gateway";
import {
  assertHoldRoom, assertPayerCap, ChargeLimitError, ChargeRateError, createCharges, MAX_REQUESTS_PER_PAYER_PER_MINUTE, createPayments, HoldLimitError, reconcileBackoffMs, recordInstantCharge, retryOnRetiredSlot, SlotRetiredError, subjectOf, tokenCipher,
} from "../src/index.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_attempts_${Date.now()}`;
let admin: pg.Pool, pool: pg.Pool, db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "../db/migrations" });
});
afterAll(async () => { await pool.end(); await admin.query(`DROP DATABASE ${NAME}`); await admin.end(); });

const tokens = tokenCipher("33".repeat(32));
let seq = 0;
const hash = () => `0x${(++seq).toString(16).padStart(64, "0")}`;

interface HubInvoice { amount: bigint; status: string }
/** A hub that keeps invoices per hash, as the real one does per tenant, and can drop its answers. */
function hub() {
  const invoicesAtHub = new Map<string, HubInvoice>();
  const payer = new Map<string, string>();
  const calls: string[] = [];
  let loseNextAnswer = false;
  const gateway = {
    tenant: async (method: string, params: Array<Record<string, string>>) => {
      calls.push(method);
      const h = params[0]!.payment_hash as string;
      if (method === "new_invoice") {
        if (invoicesAtHub.has(h)) throw new HubError(-32000, "invoice already exists");
        invoicesAtHub.set(h, { amount: BigInt(params[0]!.amount as string), status: "Open" });
        if (loseNextAnswer) { loseNextAnswer = false; throw new HubError("timeout", "new_invoice timed out"); }
        return { invoice_address: `fibd1${h.slice(2, 12)}` };
      }
      if (method === "get_invoice") {
        const inv = invoicesAtHub.get(h);
        if (!inv) throw new HubError(-32000, "invoice not found");
        return { invoice_address: `fibd1${h.slice(2, 12)}`, status: inv.status, invoice: { amount: `0x${inv.amount.toString(16)}`, data: { attrs: [] } } };
      }
      if (method === "get_payment") return payer.has(h) ? { status: payer.get(h) } : null;
      if (method === "cancel_invoice") { const inv = invoicesAtHub.get(h); if (inv) inv.status = "Cancelled"; return null; }
      return null;
    },
    paymentDelivery: async () => null,
    evictTenant: async () => null,
  } as unknown as Gateway;
  return {
    gateway, calls, invoicesAtHub, payer,
    loseNextAnswer: () => { loseNextAnswer = true; },
    plant: (h: string, amount: bigint) => invoicesAtHub.set(h, { amount, status: "Open" }),
    pay: (h: string) => { const inv = invoicesAtHub.get(h); if (inv) inv.status = "Paid"; payer.set(h, "Success"); },
  };
}

async function person(handle: string) {
  const [u] = await db.insert(users).values({ handle, displayName: handle }).returning({ id: users.id });
  const [p] = await db.insert(pockets).values({ userId: u!.id, rootSignerPubkey: `root-${handle}`, tenantId: `tenant-${handle}`, tokenCiphertext: tokens.encrypt(`token-${handle}`), lastSeenAt: new Date() }).returning();
  return { id: u!.id, pocket: p! };
}

async function pool3(userId: string): Promise<string[]> {
  const hashes = [hash(), hash(), hash()];
  for (const h of hashes) await db.insert(hashPool).values({ userId, paymentHash: h });
  return hashes;
}

const charge = (payee: Awaited<ReturnType<typeof person>>, payerId: string, extra: { subject?: string; idempotencyKey?: string } = {}) => ({
  payeeUserId: payee.id, payeePocket: payee.pocket, payerUserId: payerId, blockId: null, purpose: "tip", price: 100_000_000n,
  idempotencyKey: extra.idempotencyKey ?? `k-${hash()}`, asset: "ckb" as const, feeBasisPoints: 100, limit: null, payeeConnected: true, quote: null,
  ...(extra.subject ? { subject: extra.subject } : {}),
});

const issue = { token: "token", description: "test", currency: "Fibd", udt: null };
const requestById = async (id: string) => (await db.select().from(paymentRequests).where(eq(paymentRequests.id, id)))[0]!;

describe("a charge's hash is never poisoned (P1-1)", () => {
  test("a transaction that rolls back after choosing a hash leaves no invoice at the hub, and the hash is reused cleanly", async () => {
    const h = hub();
    const charges = createCharges({ db, gateway: h.gateway });
    const creator = await person("p11_maker");
    const fan = await person("p11_fan");
    const [first] = await pool3(creator.id);
    // The double tap of the audit: the caller's transaction fails after the request was recorded.
    await expect(db.transaction(async (tx) => {
      await recordInstantCharge(tx, charge(creator, fan.id));
      throw new Error("a later insert in the same transaction failed");
    })).rejects.toThrow("later insert");
    expect(h.calls).not.toContain("new_invoice");
    expect(h.invoicesAtHub.size).toBe(0);
    // The next sale takes the same hash, and its invoice is made.
    const req = await db.transaction((tx) => recordInstantCharge(tx, charge(creator, fan.id)));
    expect(req!.paymentHash).toBe(first);
    expect(req!.invoiceAddress).toBeNull();
    const issued = await charges.issueInvoice(req!, issue);
    expect(issued.invoiceAddress).toMatch(/^fibd1/);
    expect((await db.select().from(hashPool).where(eq(hashPool.paymentHash, first!)))[0]!.usedByRequestId).toBe(req!.id);
  });

  test("a hash that already carries another invoice is retired, and the next attempt takes a fresh one", async () => {
    const h = hub();
    const charges = createCharges({ db, gateway: h.gateway });
    const creator = await person("p11b_maker");
    const fan = await person("p11b_fan");
    const [spoiled, next] = await pool3(creator.id);
    h.plant(spoiled!, 1n); // left behind by the old code: a different invoice on the same hash
    const key = "same-tap";
    const out = await retryOnRetiredSlot(async () => {
      const req = await db.transaction((tx) => recordInstantCharge(tx, charge(creator, fan.id, { idempotencyKey: key })));
      return charges.issueInvoice(req!, issue);
    });
    expect(out.paymentHash).toBe(next);
    expect(out.invoiceAddress).toMatch(/^fibd1/);
    const [old] = await db.select().from(paymentRequests).where(eq(paymentRequests.paymentHash, spoiled!));
    expect(old!.status).toBe("failed");
    // The tap's key now names the live attempt, so a repeat finds it.
    expect(out.idempotencyKey).toBe(key);
    // The spoiled hash is never offered again.
    expect((await db.select().from(hashPool).where(eq(hashPool.paymentHash, spoiled!)))[0]!.usedByRequestId).toBe(old!.id);
  });

  test("a lost answer is recovered from the hub: the invoice that was made is adopted", async () => {
    const h = hub();
    const charges = createCharges({ db, gateway: h.gateway });
    const creator = await person("p11c_maker");
    const fan = await person("p11c_fan");
    await pool3(creator.id);
    const req = await db.transaction((tx) => recordInstantCharge(tx, charge(creator, fan.id)));
    h.loseNextAnswer();
    const issued = await charges.issueInvoice(req!, issue);
    expect(issued.invoiceAddress).toMatch(/^fibd1/);
    expect(issued.status).toBe("open");
    // A second tap finishing the same request adopts it too, without a second invoice.
    const again = await charges.issueInvoice({ ...req!, invoiceAddress: null }, issue);
    expect(again.invoiceAddress).toBe(issued.invoiceAddress);
  });

  test("a request whose time ran out before its invoice is retired, never issued", async () => {
    const h = hub();
    const charges = createCharges({ db, gateway: h.gateway });
    const creator = await person("p11d_maker");
    const fan = await person("p11d_fan");
    await pool3(creator.id);
    const req = await db.transaction((tx) => recordInstantCharge(tx, { ...charge(creator, fan.id), ttlMs: 1_000 }));
    await expect(charges.issueInvoice(req!, issue)).rejects.toBeInstanceOf(SlotRetiredError);
    expect(h.calls).not.toContain("new_invoice");
    expect((await requestById(req!.id)).status).toBe("failed");
  });
});

describe("held payments per creator are capped for every kind of order (P1-2)", () => {
  test("the cap counts holds of goals and group orders together, and refuses one more", async () => {
    const creator = await person("p12_maker");
    const fan = await person("p12_fan");
    const [b] = await db.insert(blocks).values({ userId: creator.id, type: "goal", position: 0, status: "live", title: "goal" }).returning({ id: blocks.id });
    const rows = Array.from({ length: MAX_OPEN_HOLDS_PER_CREATOR }, (_, i) => ({
      payeeUserId: creator.id, payerUserId: fan.id, blockId: b!.id, purpose: i % 2 ? "goal" : "group_order", paymentHash: hash(), hashAlgorithm: "sha256",
      invoiceAddress: "fibd1x", assetId: "ckb", assetAmount: 1n, kind: "hold" as const, status: (i % 3 ? "held" : "open") as "held" | "open",
      holdDeadlineAt: new Date(Date.now() + 86_400_000), expiresAt: new Date(Date.now() + 86_400_000), platformFee: 0n, idempotencyKey: `cap-${i}`,
    }));
    await db.insert(paymentRequests).values(rows.slice(0, -1));
    await db.transaction((tx) => assertHoldRoom(tx, creator.id)); // one below the cap: allowed
    await db.insert(paymentRequests).values(rows.slice(-1));
    await expect(db.transaction((tx) => assertHoldRoom(tx, creator.id))).rejects.toBeInstanceOf(HoldLimitError);
  });
});

describe("a payment that lands on an earlier attempt is applied to what it paid for (P1-3, P1-5)", () => {
  async function attempt(creator: Awaited<ReturnType<typeof person>>, payerId: string, subject: string) {
    const req = await db.transaction((tx) => recordInstantCharge(tx, charge(creator, payerId, { subject })));
    return req!;
  }

  test("a bill: the first attempt lands after a second replaced it, and the bill reads paid by it", async () => {
    const h = hub();
    const charges = createCharges({ db, gateway: h.gateway });
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const issuer = await person("p13_issuer");
    const [ann, bob] = [await person("p13_ann"), await person("p13_bob")];
    await pool3(issuer.id);
    const [bill] = await db.insert(invoices).values({ issuerUserId: issuer.id, number: 1, slug: `bill-${hash().slice(-24)}`, clientLabel: "c", title: "t", lines: [], total: 100_000_000n, dueAt: new Date(Date.now() + 86_400_000) }).returning();
    const first = await charges.issueInvoice(await attempt(issuer, ann.id, subjectOf("invoice", bill!.id)), issue);
    const second = await charges.issueInvoice(await attempt(issuer, bob.id, subjectOf("invoice", bill!.id)), issue);
    await db.update(invoices).set({ paymentRequestId: second.id }).where(eq(invoices.id, bill!.id));
    h.pay(first.paymentHash);
    expect(await payments.reconcile(first.id)).toBe("paid");
    const after = (await db.select().from(invoices).where(eq(invoices.id, bill!.id)))[0]!;
    expect(after).toMatchObject({ status: "paid", paymentRequestId: first.id, payerUserId: ann.id });
    // Bob's attempt landing as well is still recorded: the bill was paid twice, and that is logged.
    h.pay(second.paymentHash);
    expect(await payments.reconcile(second.id)).toBe("paid");
    expect(await db.select().from(receipts).where(eq(receipts.paymentRequestId, second.id))).toHaveLength(1);
  });

  test("a voided bill that is paid anyway reads paid, with the payment kept (P1-5)", async () => {
    const h = hub();
    const charges = createCharges({ db, gateway: h.gateway });
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const issuer = await person("p15_issuer");
    const ann = await person("p15_ann");
    await pool3(issuer.id);
    const [bill] = await db.insert(invoices).values({ issuerUserId: issuer.id, number: 1, slug: `bill-${hash().slice(-24)}`, clientLabel: "c", title: "t", lines: [], total: 100_000_000n, dueAt: new Date(Date.now() + 86_400_000) }).returning();
    const req = await charges.issueInvoice(await attempt(issuer, ann.id, subjectOf("invoice", bill!.id)), issue);
    await db.update(invoices).set({ paymentRequestId: req.id, status: "void" }).where(eq(invoices.id, bill!.id));
    h.pay(req.paymentHash);
    await payments.reconcile(req.id);
    expect((await db.select().from(invoices).where(eq(invoices.id, bill!.id)))[0]).toMatchObject({ status: "paid", paymentRequestId: req.id });
  });

  test("a split share: a late success on the old attempt marks the share paid, so it is not paid again", async () => {
    const h = hub();
    const charges = createCharges({ db, gateway: h.gateway });
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const owner = await person("p13s_owner");
    const collab = await person("p13s_collab");
    await pool3(collab.id);
    const [source] = await db.insert(paymentRequests).values({ payeeUserId: owner.id, purpose: "tip", paymentHash: hash(), invoiceAddress: "fibd1s", assetId: "ckb", assetAmount: 1_000_000_000n,
      kind: "instant", status: "paid", expiresAt: new Date(), platformFee: 0n, idempotencyKey: `src-${hash()}` }).returning();
    const [share] = await db.insert(splitPayouts).values({ sourceRequestId: source!.id, recipientUserId: collab.id, basisPoints: 5000, assetAmount: 100_000_000n }).returning();
    const old = await charges.issueInvoice(await attempt(collab, owner.id, subjectOf("split_payout", share!.id)), issue);
    const fresh = await charges.issueInvoice(await attempt(collab, owner.id, subjectOf("split_payout", share!.id)), issue);
    await db.update(splitPayouts).set({ paymentRequestId: fresh.id, paymentHash: fresh.paymentHash }).where(eq(splitPayouts.id, share!.id));
    h.pay(old.paymentHash);
    await payments.reconcile(old.id);
    expect((await db.select().from(splitPayouts).where(eq(splitPayouts.id, share!.id)))[0]).toMatchObject({ status: "paid", paymentRequestId: old.id });
  });

  test("a club month: applied when it lands, from the time it was paid, by the reconciler (P1-3, P2-7)", async () => {
    const h = hub();
    const charges = createCharges({ db, gateway: h.gateway });
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("p13m_maker");
    const member = await person("p13m_member");
    await pool3(creator.id);
    const [b] = await db.insert(blocks).values({ userId: creator.id, type: "membership", position: 0, status: "live", title: "club" }).returning({ id: blocks.id });
    const [m] = await db.insert(memberships).values({ blockId: b!.id, memberUserId: member.id }).returning();
    const old = await charges.issueInvoice(await attempt(creator, member.id, subjectOf("membership", m!.id)), issue);
    const fresh = await charges.issueInvoice(await attempt(creator, member.id, subjectOf("membership", m!.id)), issue);
    await db.update(memberships).set({ renewalRequestId: fresh.id }).where(eq(memberships.id, m!.id));
    h.pay(old.paymentHash);
    await payments.reconcile(old.id);
    const row = (await db.select().from(memberships).where(eq(memberships.id, m!.id)))[0]!;
    expect(row.monthsPaid).toBe(1);
    const [receipt] = await db.select().from(receipts).where(eq(receipts.paymentRequestId, old.id));
    const paidAt = Date.parse((receipt!.summary as { paidAt: string }).paidAt);
    const expected = new Date(paidAt);
    expected.setUTCMonth(expected.getUTCMonth() + 1);
    expect(Math.abs(row.currentPeriodEnd!.getTime() - expected.getTime())).toBeLessThan(4 * 86_400_000);
    // The newer attempt is still the one the club waits on.
    expect(row.renewalRequestId).toBe(fresh.id);
  });
});

describe("the reconciler reads due requests, oldest first, and backs off (P2-2)", () => {
  test("a pass skips requests not yet due, and an unchanged request is pushed back", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("p22_maker");
    const fan = await person("p22_fan");
    await pool3(creator.id);
    const due = await db.transaction((tx) => recordInstantCharge(tx, charge(creator, fan.id)));
    const later = await db.transaction((tx) => recordInstantCharge(tx, charge(creator, fan.id)));
    await db.update(paymentRequests).set({ nextCheckAt: new Date(Date.now() + 3_600_000) }).where(eq(paymentRequests.id, later!.id));

    await payments.reconcileOpen({ all: true });

    // The due request was read and now waits its turn; the other, not due for an hour, was left alone.
    const laterAt = (await requestById(later!.id)).nextCheckAt!.getTime();
    expect(laterAt).toBeGreaterThan(Date.now() + 3_500_000);
    expect((await requestById(due!.id)).nextCheckAt!.getTime()).toBeGreaterThan(Date.now());
    expect(reconcileBackoffMs(0)).toBe(30_000);
    expect(reconcileBackoffMs(30 * 86_400_000)).toBe(3_600_000);
  });
});

describe("unpaid requests past their time are closed by the hub's word (P2-1)", () => {
  test("an open invoice is cancelled and its request expires; one on its way is left; one never issued expires", async () => {
    const h = hub();
    const charges = createCharges({ db, gateway: h.gateway });
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const creator = await person("p21_maker");
    const fan = await person("p21_fan");
    await pool3(creator.id);
    const abandoned = await charges.issueInvoice((await db.transaction((tx) => recordInstantCharge(tx, charge(creator, fan.id))))!, issue);
    const onItsWay = await charges.issueInvoice((await db.transaction((tx) => recordInstantCharge(tx, charge(creator, fan.id))))!, issue);
    const neverIssued = (await db.transaction((tx) => recordInstantCharge(tx, charge(creator, fan.id))))!;
    const past = new Date(Date.now() - 3_600_000);
    for (const id of [abandoned.id, onItsWay.id, neverIssued.id]) await db.update(paymentRequests).set({ expiresAt: past }).where(eq(paymentRequests.id, id));
    h.payer.set(onItsWay.paymentHash, "Inflight");
    await payments.expireLapsed();
    expect((await requestById(abandoned.id)).status).toBe("expired");
    expect(h.invoicesAtHub.get(abandoned.paymentHash)!.status).toBe("Cancelled");
    expect((await requestById(onItsWay.id)).status).toBe("open");
    expect((await requestById(neverIssued.id)).status).toBe("expired");
  });
});

describe("a confirm that races the deadline never signs for a closing order (P1-4)", () => {
  async function filledOrder(handle: string, deadlineInMs: number) {
    const creator = await person(handle);
    const [b] = await db.insert(blocks).values({ userId: creator.id, type: "group_order", position: 0, status: "live", title: "order" }).returning({ id: blocks.id });
    const [c] = await db.insert(campaigns).values({ blockId: b!.id, kind: "group_order", targetCount: 2, unitPriceMinor: 1n, deadlineAt: new Date(Date.now() + deadlineInMs), status: "filled" }).returning({ id: campaigns.id });
    return c!.id;
  }
  const orderRow = async (id: string) => (await db.select().from(campaigns).where(eq(campaigns.id, id)))[0]!;

  test("a filled order before its deadline moves to settling once; a repeat says it is already confirmed", async () => {
    const payments = createPayments({ db, gateway: hub().gateway, tokens });
    const id = await filledOrder("p14_a", 3_600_000);
    expect((await payments.beginSettlement(id)).outcome).toBe("started");
    expect((await orderRow(id)).status).toBe("settling");
    expect((await payments.beginSettlement(id)).outcome).toBe("already");
    expect(await payments.recordAttestation(id, { sig: "s" })).toEqual({ sig: "s" });
  });

  test("an order the worker already moved to closing is refused, and no signature can be kept for it", async () => {
    const payments = createPayments({ db, gateway: hub().gateway, tokens });
    const id = await filledOrder("p14_b", 3_600_000);
    await db.update(campaigns).set({ status: "closing", closedReason: "deadline" }).where(eq(campaigns.id, id));
    expect((await payments.beginSettlement(id)).outcome).toBe("refused");
    expect(await payments.recordAttestation(id, { sig: "s" })).toBeNull();
    expect((await orderRow(id)).attestation).toBeNull();
  });

  test("a filled order past its deadline is refused by the database's clock, whatever the reconciler last read", async () => {
    const payments = createPayments({ db, gateway: hub().gateway, tokens });
    const id = await filledOrder("p14_c", -1_000);
    expect((await payments.beginSettlement(id)).outcome).toBe("refused");
    expect((await orderRow(id)).status).toBe("filled");
  });

  test("a signature that could not be made puts the order back to filled", async () => {
    const payments = createPayments({ db, gateway: hub().gateway, tokens });
    const id = await filledOrder("p14_d", 3_600_000);
    const s = await payments.beginSettlement(id);
    await payments.undoSettlement(id, s.confirmedAt!);
    expect(await orderRow(id)).toMatchObject({ status: "filled", confirmedAt: null });
  });
});

describe("one payer can start only so many payments a minute (audit 05, P3-3)", () => {
  test("past MAX_REQUESTS_PER_PAYER_PER_MINUTE the next is refused with nothing claimed, whatever finished meanwhile", async () => {
    const payer = await person("rate_payer");
    const creatorHashes: string[] = [];
    // Payments created in the last minute that already finished still count toward the rate.
    for (let i = 0; i < MAX_REQUESTS_PER_PAYER_PER_MINUTE; i++) {
      const h = hash();
      creatorHashes.push(h);
      await db.insert(paymentRequests).values({
        payeeUserId: payer.id, payerUserId: payer.id, purpose: "tip", paymentHash: h, invoiceAddress: "fibd1", assetId: "ckb", assetAmount: 1n,
        kind: "instant", status: "paid", expiresAt: new Date(Date.now() + 3_600_000), platformFee: 0n, idempotencyKey: `rate-${h}`,
      });
    }
    await expect(db.transaction((tx) => assertPayerCap(tx, payer.id))).rejects.toBeInstanceOf(ChargeRateError);
    await expect(db.transaction((tx) => assertPayerCap(tx, payer.id))).rejects.toBeInstanceOf(ChargeLimitError);
    // A minute later the rate has room again.
    await db.update(paymentRequests).set({ createdAt: new Date(Date.now() - 61_000) }).where(eq(paymentRequests.payerUserId, payer.id));
    await expect(db.transaction((tx) => assertPayerCap(tx, payer.id))).resolves.toBeUndefined();
  });
});
