/**
 * Refunds (ADR-170) and multi-unit joins (ADR-172) against a real PostgreSQL, through the same
 * reconciler that moves every payment: a refund's returning payment landing marks the sale
 * refunded; a failed one lets go so it can be sent again; places are counted in units.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import pg from "pg";
import { blocks, campaignParticipants, campaigns, memberships, paymentRequests, pockets, receipts, refunds, schema, splitPayouts, splitRules, users } from "@tsunagu/db";
import type { Gateway } from "@tsunagu/gateway";
import { createPayments, tokenCipher } from "../src/index.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_features_${Date.now()}`;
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

function hub() {
  const state = new Map<string, { invoice?: string; payment?: string }>();
  const gateway = {
    tenant: async (method: string, params: Array<{ payment_hash: string }>) => {
      const s = state.get(params[0]!.payment_hash);
      if (method === "get_invoice") return s?.invoice ? { status: s.invoice } : null;
      if (method === "get_payment") return s?.payment ? { status: s.payment } : null;
      return null;
    },
    paymentDelivery: async () => null,
  } as unknown as Gateway;
  return { gateway, set: (h: string, s: { invoice?: string; payment?: string }) => state.set(h, s) };
}

async function person(handle: string) {
  const [u] = await db.insert(users).values({ handle, displayName: handle }).returning({ id: users.id });
  await db.insert(pockets).values({ userId: u!.id, rootSignerPubkey: `root-${handle}`, tenantId: `tenant-${handle}`, tokenCiphertext: tokens.encrypt(`token-${handle}`), lastSeenAt: new Date() });
  return u!.id;
}

async function request(payee: string, payer: string, purpose: string, status: "open" | "paid", blockId: string | null = null, amount = 990_000_000n, fee = 10_000_000n) {
  const h = hash();
  const [r] = await db.insert(paymentRequests).values({
    payeeUserId: payee, payerUserId: payer, blockId, purpose, paymentHash: h, invoiceAddress: "fibd1test", assetId: "ckb", assetAmount: amount, kind: "instant",
    expiresAt: new Date(Date.now() + 3_600_000), platformFee: fee, idempotencyKey: `k-${h}`, status, ...(status === "paid" ? { heldAt: new Date() } : {}),
  }).returning({ id: paymentRequests.id });
  return { id: r!.id, hash: h };
}

describe("a creator's refund (ADR-170)", () => {
  test("when the returning payment lands, the sale reads refunded and its pending split shares stop being owed", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const hana = await person("hana_r");
    const fan = await person("fan_r");
    const pal = await person("pal_r");
    const [b] = await db.insert(blocks).values({ userId: hana, type: "shop_item", position: 0, status: "live", title: "Zine" }).returning({ id: blocks.id });
    await db.insert(splitRules).values({ userId: hana, blockId: b!.id, recipients: [{ user_id: pal, basis_points: 1000 }] });
    const sale = await request(hana, fan, "shop_item", "paid", b!.id);
    await db.insert(splitPayouts).values({ sourceRequestId: sale.id, recipientUserId: pal, basisPoints: 1000, assetAmount: 99_000_000n });
    // Hana's pocket pays the fan back: a request from her to the fan, purpose "refund".
    const back = await request(fan, hana, "refund", "open", b!.id, 1_000_000_000n, 10_101_011n);
    await db.insert(refunds).values({ sourceRequestId: sale.id, creatorUserId: hana, payerUserId: fan, assetAmount: 1_000_000_000n, assetId: "ckb", reason: "Sold out", paymentRequestId: back.id, paymentHash: back.hash });

    h.set(back.hash, { invoice: "Paid", payment: "Success" });
    expect(await payments.reconcile(back.id)).toBe("paid");
    const [r] = await db.select().from(refunds).where(eq(refunds.sourceRequestId, sale.id));
    expect(r).toMatchObject({ status: "paid" });
    expect(r!.paidAt).not.toBeNull();
    expect((await db.select({ s: paymentRequests.status }).from(paymentRequests).where(eq(paymentRequests.id, sale.id)))[0]!.s).toBe("refunded");
    // The fan gets a receipt for the money that came back; the refund itself records no split shares.
    expect(await db.select().from(receipts).where(eq(receipts.paymentRequestId, back.id))).toHaveLength(1);
    expect(await db.select().from(splitPayouts).where(eq(splitPayouts.sourceRequestId, back.id))).toHaveLength(0);
  });

  test("a returning payment that fails lets go of the refund, so it can be sent again, and the sale stays paid", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const hana = await person("hana_f");
    const fan = await person("fan_f");
    const sale = await request(hana, fan, "tip", "paid");
    const back = await request(fan, hana, "refund", "open");
    await db.insert(refunds).values({ sourceRequestId: sale.id, creatorUserId: hana, payerUserId: fan, assetAmount: 1_000_000_000n, assetId: "ckb", paymentRequestId: back.id, paymentHash: back.hash });
    h.set(back.hash, { payment: "Failed" });
    expect(await payments.reconcile(back.id)).toBe("failed");
    expect((await db.select().from(refunds).where(eq(refunds.sourceRequestId, sale.id)))[0]).toMatchObject({ status: "sending", paymentRequestId: null, paymentHash: null });
    expect((await db.select({ s: paymentRequests.status }).from(paymentRequests).where(eq(paymentRequests.id, sale.id)))[0]!.s).toBe("paid");
  });

  test("refunding a club month ends that membership now", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const hana = await person("hana_m");
    const fan = await person("fan_m");
    const [b] = await db.insert(blocks).values({ userId: hana, type: "membership", position: 0, status: "live", title: "Club" }).returning({ id: blocks.id });
    const month = await request(hana, fan, "membership", "paid", b!.id);
    await db.insert(memberships).values({ blockId: b!.id, memberUserId: fan, status: "active", currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000), monthsPaid: 1 });
    const back = await request(fan, hana, "refund", "open", b!.id);
    await db.insert(refunds).values({ sourceRequestId: month.id, creatorUserId: hana, payerUserId: fan, assetAmount: 1_000_000_000n, assetId: "ckb", paymentRequestId: back.id, paymentHash: back.hash });
    h.set(back.hash, { invoice: "Paid", payment: "Success" });
    await payments.reconcile(back.id);
    const [m] = await db.select().from(memberships).where(eq(memberships.blockId, b!.id));
    expect(m!.status).toBe("cancelled");
    // Ended at the database's now, not 20 days on (its clock may differ from this process by seconds).
    expect(m!.currentPeriodEnd!.getTime()).toBeLessThan(Date.now() + 60_000);
  });
});

describe("places are counted in units (ADR-172)", () => {
  test("one joiner holding 2 and another holding 1 fill a 3-place order", async () => {
    const h = hub();
    const payments = createPayments({ db, gateway: h.gateway, tokens });
    const maker = await person("maker_u");
    const [ana, ben] = [await person("ana_u"), await person("ben_u")];
    const [b] = await db.insert(blocks).values({ userId: maker, type: "group_order", position: 0, status: "live", title: "Tees", currency: "CKB" }).returning({ id: blocks.id });
    const [c] = await db.insert(campaigns).values({ blockId: b!.id, kind: "group_order", targetCount: 3, unitPriceMinor: 500_000_000n, deadlineAt: new Date(Date.now() + 3 * 86_400_000), status: "open" }).returning({ id: campaigns.id });
    const place = async (fan: string, quantity: number) => {
      const hh = hash();
      const [r] = await db.insert(paymentRequests).values({
        payeeUserId: maker, payerUserId: fan, blockId: b!.id, purpose: "group_order", paymentHash: hh, hashAlgorithm: "sha256", invoiceAddress: "fibd1test", assetId: "ckb",
        assetAmount: 495_000_000n * BigInt(quantity), kind: "hold", holdDeadlineAt: new Date(Date.now() + 3 * 86_400_000), expiresAt: new Date(Date.now() + 3 * 86_400_000),
        platformFee: 5_000_000n * BigInt(quantity), idempotencyKey: `j-${hh}`,
      }).returning({ id: paymentRequests.id });
      await db.insert(campaignParticipants).values({ campaignId: c!.id, payerUserId: fan, paymentRequestId: r!.id, status: "joining", pledge: {}, quantity });
      return hh;
    };
    const a = await place(ana, 2);
    h.set(a, { invoice: "Received", payment: "Inflight" });
    expect(await payments.reconcileCampaign(c!.id)).toBe("open");
    const bb = await place(ben, 1);
    h.set(bb, { invoice: "Received", payment: "Inflight" });
    expect(await payments.reconcileCampaign(c!.id)).toBe("filled");
  });
});
