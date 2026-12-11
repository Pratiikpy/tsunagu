/**
 * Shop checkout pricing against a real PostgreSQL (ADR-220, ADR-221): choices with their own stock,
 * discount codes with limits, and the re-check under the checkout's lock. The database is fresh and
 * migrated from packages/db/migrations; the server module is replaced by a handle to it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { schema } from "@tsunagu/db";
import { applyLocalPricing, defaultShopConfig, type ShopConfig } from "@tsunagu/core";

vi.mock("server-only", () => ({}));
const holder: { db: ReturnType<typeof drizzle<typeof schema>> | null } = { db: null };
vi.mock("../lib/server", () => ({ get db() { return holder.db; } }));
vi.mock("../lib/rates", () => ({ currentRates: async () => ({ at: new Date().toISOString(), source: "test", perCkb: { usd: 0.01, jpy: 1.5 } }) }));

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_test_shopquote_${Date.now()}`;
const CKB = 100_000_000n;
let admin: pg.Pool, pool: pg.Pool;
let q: typeof import("../lib/shop-quote");
let creatorId = "", buyerId = "", blockId = "";

const config: ShopConfig = {
  ...defaultShopConfig(), stock: null, maxPerOrder: 5,
  delivery: [{ id: "meetup", kind: "meetup", label: "Meet-up", fee: 0n }, { id: "courier", kind: "courier", label: "Courier", fee: 3n * CKB }],
  variants: [{ id: "s", label: "S", price: 10n * CKB, stock: 2 }, { id: "xl", label: "XL", price: 12n * CKB, stock: null }],
};
const view = () => ({ id: blockId, title: "Tee", status: "live" as const, config, local: null, userId: creatorId, asset: "ckb" as const });

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  holder.db = drizzle(pool, { schema });
  await migrate(holder.db, { migrationsFolder: "../../packages/db/migrations" });
  const [c] = await holder.db.insert(schema.users).values({ handle: "tee_maker" }).returning();
  const [b] = await holder.db.insert(schema.users).values({ handle: "tee_buyer" }).returning();
  creatorId = c!.id; buyerId = b!.id;
  const [blk] = await holder.db.insert(schema.blocks).values({ userId: creatorId, type: "shop_item", position: 0, title: "Tee", status: "live", config: {} }).returning();
  blockId = blk!.id;
  q = await import("../lib/shop-quote");
}, 60_000);
afterAll(async () => {
  await pool.end();
  await admin.query(`DROP DATABASE ${NAME}`);
  await admin.end();
});

let n = 0;
/** A paid (or still open) order for `quantity` of a choice, optionally with a code. */
async function order(variantId: string | null, quantity: number, status: "paid" | "open" | "failed", codeId: string | null = null) {
  const db = holder.db!;
  n += 1;
  const [r] = await db.insert(schema.paymentRequests).values({
    payeeUserId: creatorId, payerUserId: buyerId, blockId, purpose: "shop_item", requesterKey: "k", idempotencyKey: `i${n}`, paymentHash: `0x${n.toString(16).padStart(64, "0")}`,
    assetId: "ckb", assetAmount: 1n, platformFee: 0n, quote: {}, kind: "instant", status, expiresAt: new Date(Date.now() + 600_000),
  }).returning();
  const [o] = await db.insert(schema.shopOrders).values({ blockId, buyerUserId: buyerId, paymentRequestId: r!.id, quantity, delivery: {} }).returning();
  await db.insert(schema.shopOrderDetails).values({
    orderId: o!.id, blockId, variantId, variantLabel: variantId ? variantId.toUpperCase() : null,
    discountCodeId: codeId, discountCode: codeId ? "C" : null, discountAmount: codeId ? 1n : null, listTotal: 1n,
  });
}

describe("shop quotes", () => {
  it("prices the chosen choice and delivery, and refuses a missing choice", async () => {
    const quote = await q.quoteShop(view(), config, { quantity: 2, deliveryId: "courier", variantId: "xl", code: null });
    expect(quote.total).toBe(27n * CKB);
    expect(quote.discount).toBeNull();
    await expect(q.quoteShop(view(), config, { quantity: 1, deliveryId: "meetup", variantId: null, code: null })).rejects.toThrow(/Choose which one/);
  });

  it("counts each choice's stock from paid and open orders, not failed ones", async () => {
    await order("s", 1, "paid");
    await order("s", 3, "failed");
    expect(await q.variantsLeft({ id: blockId, config })).toEqual({ s: 1, xl: null });
    await order("s", 1, "open");
    expect((await q.variantsLeft({ id: blockId, config })).s).toBe(0);
  });

  it("re-checks a choice's stock under the lock", async () => {
    const quote = await q.quoteShop(view(), config, { quantity: 1, deliveryId: "meetup", variantId: "s", code: null });
    const refusal = await holder.db!.transaction((tx) => q.recheckInTx(tx, view(), quote, 1));
    expect(refusal).toMatch(/S is sold out/);
  });

  it("applies a percentage code to the items only, never the delivery", async () => {
    await holder.db!.insert(schema.discountCodes).values({ userId: creatorId, code: "TEN", kind: "percent", percent: 10, currency: "ckb" });
    const quote = await q.quoteShop(view(), config, { quantity: 2, deliveryId: "courier", variantId: "xl", code: "TEN" });
    expect(quote.discount?.off).toBe(24n * CKB / 10n);
    expect(quote.total).toBe(24n * CKB - 24n * CKB / 10n + 3n * CKB);
    expect(quote.listTotal).toBe(27n * CKB);
  });

  it("refuses an unknown, paused, other-item, used-up or mismatched code, in words", async () => {
    const db = holder.db!;
    const base = { quantity: 1, deliveryId: "meetup", variantId: "xl" } as const;
    await expect(q.quoteShop(view(), config, { ...base, code: "NOPE" })).rejects.toThrow(/doesn't exist/);
    await db.insert(schema.discountCodes).values({ userId: creatorId, code: "PAUSED", kind: "percent", percent: 10, currency: "ckb", active: false });
    await expect(q.quoteShop(view(), config, { ...base, code: "PAUSED" })).rejects.toThrow(/isn't active/);
    const [other] = await db.insert(schema.blocks).values({ userId: creatorId, type: "shop_item", position: 1, title: "Mug", status: "live", config: {} }).returning();
    await db.insert(schema.discountCodes).values({ userId: creatorId, code: "MUGONLY", kind: "percent", percent: 10, currency: "ckb", blockId: other!.id });
    await expect(q.quoteShop(view(), config, { ...base, code: "MUGONLY" })).rejects.toThrow(/different item/);
    await db.insert(schema.discountCodes).values({ userId: creatorId, code: "YEN", kind: "fixed", amount: 500n, currency: "jpy" });
    await expect(q.quoteShop(view(), config, { ...base, code: "YEN" })).rejects.toThrow(/JPY/);
    const [once] = await db.insert(schema.discountCodes).values({ userId: creatorId, code: "ONCE", kind: "fixed", amount: 2n * CKB, currency: "ckb", maxUses: 1 }).returning();
    const quote = await q.quoteShop(view(), config, { ...base, code: "ONCE" });
    expect(quote.total).toBe(10n * CKB);
    await order("xl", 1, "paid", once!.id);
    expect(await q.codeUses(once!.id)).toBe(1);
    await expect(q.quoteShop(view(), config, { ...base, code: "ONCE" })).rejects.toThrow(/used up/);
    const refusal = await db.transaction((tx) => q.recheckInTx(tx, view(), quote, 1));
    expect(refusal).toMatch(/used up/);
  });

  it("converts a fixed code in her own money at today's rate, rounding down", async () => {
    await holder.db!.insert(schema.discountCodes).values({ userId: creatorId, code: "YEN150", kind: "fixed", amount: 150n, currency: "jpy" });
    const local = { currency: "jpy", fields: { price: "1500", "variants[].price": ["1500", "1800"] } };
    // Today's prices at 1.5 yen per CKB: 1,800 yen is 1,200 CKB; 150 yen off is exactly 100 CKB.
    const pricedToday = applyLocalPricing(config, local, 1.5);
    const quote = await q.quoteShop({ ...view(), local }, pricedToday, { quantity: 1, deliveryId: "meetup", variantId: "xl", code: "YEN150" });
    expect(quote.discount?.off).toBe(100n * CKB);
    expect(quote.total).toBe(1100n * CKB);
  });
});

describe("wrong-code throttle", () => {
  it("allows a few wrong codes a minute, then refuses", () => {
    const key = `addr|${Date.now()}`;
    for (let i = 0; i < q.CODE_MISSES_PER_MINUTE; i++) expect(q.tooManyMisses(key, 1_000)).toBe(false);
    expect(q.tooManyMisses(key, 1_000)).toBe(true);
    expect(q.tooManyMisses(key, 61_001)).toBe(false);
  });
});
