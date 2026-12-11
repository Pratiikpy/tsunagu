import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as base from "../src/schema.js";
import * as extras from "../src/schema-extras.js";

const s = { ...base, ...extras };
const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_test_extras_${Date.now()}`;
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

describe("migration 0090 (shop extras, link block)", () => {
  test("a link block can be stored", async () => {
    const [u] = await db.insert(s.users).values({ handle: "link_maker" }).returning();
    const [b] = await db.insert(s.blocks).values({ userId: u!.id, type: "link", position: 0, title: "My shop", config: { url: "https://example.org" } }).returning();
    expect(b!.type).toBe("link");
  });

  test("discount codes: format, one kind at a time, unique per creator", async () => {
    const [u] = await db.insert(s.users).values({ handle: "code_maker" }).returning();
    await db.insert(s.discountCodes).values({ userId: u!.id, code: "SPRING10", kind: "percent", percent: 10, currency: "ckb" });
    await db.insert(s.discountCodes).values({ userId: u!.id, code: "YEN500", kind: "fixed", amount: 500n, currency: "jpy" });
    await expect(db.insert(s.discountCodes).values({ userId: u!.id, code: "SPRING10", kind: "percent", percent: 5, currency: "ckb" })).rejects.toThrow();
    await expect(db.insert(s.discountCodes).values({ userId: u!.id, code: "spring", kind: "percent", percent: 5, currency: "ckb" })).rejects.toThrow();
    await expect(db.insert(s.discountCodes).values({ userId: u!.id, code: "TOOMUCH", kind: "percent", percent: 95, currency: "ckb" })).rejects.toThrow();
    await expect(db.insert(s.discountCodes).values({ userId: u!.id, code: "BOTH", kind: "percent", percent: 5, amount: 1n, currency: "ckb" })).rejects.toThrow();
    await expect(db.insert(s.discountCodes).values({ userId: u!.id, code: "ZERO", kind: "fixed", amount: 0n, currency: "ckb" })).rejects.toThrow();
    const [other] = await db.insert(s.users).values({ handle: "code_maker_2" }).returning();
    await db.insert(s.discountCodes).values({ userId: other!.id, code: "SPRING10", kind: "percent", percent: 10, currency: "ckb" });
  });

  test("order details: a discount needs a code and a positive amount; a choice needs its name", async () => {
    const [u] = await db.insert(s.users).values({ handle: "shop_maker" }).returning();
    const [buyer] = await db.insert(s.users).values({ handle: "shop_buyer" }).returning();
    const [b] = await db.insert(s.blocks).values({ userId: u!.id, type: "shop_item", position: 0, title: "Tee", config: {} }).returning();
    const [r] = await db.insert(s.paymentRequests).values({
      payeeUserId: u!.id, payerUserId: buyer!.id, blockId: b!.id, purpose: "shop_item", requesterKey: "k", idempotencyKey: "idem-1", paymentHash: `0x${"ab".repeat(32)}`,
      assetId: "ckb", assetAmount: 1n, platformFee: 0n, quote: {}, kind: "instant", status: "open", expiresAt: new Date(Date.now() + 60_000),
    }).returning();
    const [o] = await db.insert(s.shopOrders).values({ blockId: b!.id, buyerUserId: buyer!.id, paymentRequestId: r!.id, quantity: 1, delivery: {} }).returning();
    await expect(db.insert(s.shopOrderDetails).values({ orderId: o!.id, blockId: b!.id, discountCode: "X", discountAmount: 0n, listTotal: 1n })).rejects.toThrow();
    await expect(db.insert(s.shopOrderDetails).values({ orderId: o!.id, blockId: b!.id, variantId: "m", listTotal: 1n })).rejects.toThrow();
    await db.insert(s.shopOrderDetails).values({ orderId: o!.id, blockId: b!.id, variantId: "m", variantLabel: "M", discountCode: "SPRING10", discountAmount: 5n, listTotal: 50n });
  });
});
