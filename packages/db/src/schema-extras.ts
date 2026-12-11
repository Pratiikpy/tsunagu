/**
 * Shop discount codes and the details of each order's choice and discount (ADR-220, ADR-221).
 * Kept beside schema.ts so the money tables stay in one place; migrations from 0090.
 */
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { v7 as uuidv7 } from "uuid";
import { amount, asks, blocks, mediaAssets, shopOrders, users } from "./schema.js";

const id = () => uuid("id").primaryKey().$defaultFn(() => uuidv7());
const stamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
};

/** A creator's discount code for her shop items (ADR-221). The code is stored upper case. */
export const discountCodes = pgTable("discount_codes", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** Only for this item; null for every shop item of hers. */
  blockId: uuid("block_id").references(() => blocks.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  kind: text("kind").notNull(),
  percent: integer("percent"),
  /** The amount off in the smallest unit of `currency` (fixed codes only). */
  amount: amount("amount"),
  /** "ckb", "rusd", or the local currency the item's prices are set in. */
  currency: text("currency").notNull(),
  maxUses: integer("max_uses"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  active: boolean("active").notNull().default(true),
  ...stamps,
}, (t) => [
  uniqueIndex("discount_codes_user_code_key").on(t.userId, t.code),
  check("discount_codes_code_format", sql`${t.code} ~ '^[A-Z0-9-]{3,20}$'`),
  check("discount_codes_kind", sql`(${t.kind} = 'percent' AND ${t.percent} BETWEEN 1 AND 90 AND ${t.amount} IS NULL) OR (${t.kind} = 'fixed' AND ${t.amount} > 0 AND ${t.percent} IS NULL)`),
  check("discount_codes_max_uses", sql`${t.maxUses} IS NULL OR ${t.maxUses} BETWEEN 1 AND 100000`),
  check("discount_codes_currency", sql`${t.currency} ~ '^[a-z]{3,4}$'`),
]);

/**
 * What one shop order chose and saved (ADR-220, ADR-221): its choice, and the code it used with the
 * amount it took off. `listTotal` is what the order would have cost without the code; the order's
 * payment request carries what the buyer actually pays.
 */
export const shopOrderDetails = pgTable("shop_order_details", {
  orderId: uuid("order_id").primaryKey().references(() => shopOrders.id, { onDelete: "cascade" }),
  /** The block this order is for, so a choice's stock is counted without a join. */
  blockId: uuid("block_id").notNull().references(() => blocks.id, { onDelete: "cascade" }),
  variantId: text("variant_id"),
  /** The choice's name when bought, so a later rename doesn't change the receipt. */
  variantLabel: text("variant_label"),
  discountCodeId: uuid("discount_code_id").references(() => discountCodes.id, { onDelete: "set null" }),
  /** The code as typed (upper case), kept when the code is later deleted. */
  discountCode: text("discount_code"),
  discountAmount: amount("discount_amount"),
  listTotal: amount("list_total").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("shop_order_details_variant_idx").on(t.blockId, t.variantId),
  index("shop_order_details_code_idx").on(t.discountCodeId),
  check("shop_order_details_discount", sql`(${t.discountCode} IS NULL AND ${t.discountAmount} IS NULL) OR (${t.discountCode} IS NOT NULL AND ${t.discountAmount} > 0)`),
  check("shop_order_details_variant", sql`(${t.variantId} IS NULL) = (${t.variantLabel} IS NULL)`),
]);

/**
 * The content key of a file attached to a club post (ADR-224), sealed with the server's token key.
 * The file is encrypted on the creator's device; members' browsers get this key only while they may
 * read the club's posts, and decrypt the file themselves. Unlike an unlock, Tsunagu could open it.
 */
export const clubPostKeys = pgTable("club_post_keys", {
  mediaAssetId: uuid("media_asset_id").primaryKey().references(() => mediaAssets.id, { onDelete: "cascade" }),
  blockId: uuid("block_id").notNull().references(() => blocks.id, { onDelete: "cascade" }),
  sealedKey: text("sealed_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("club_post_keys_block_idx").on(t.blockId)]);

/**
 * People a creator no longer takes requests from (ADR-226): an abusive question, commission or
 * booking can be declined and its asker blocked. She can unblock them at any time.
 */
export const requestBlocks = pgTable("request_blocks", {
  creatorUserId: uuid("creator_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  blockedUserId: uuid("blocked_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.creatorUserId, t.blockedUserId] })]);

/**
 * What an asker thought of a delivered request (ADR-226): helpful or not, once per request, changeable.
 * The creator's request page shows the count to everyone deciding whether to ask.
 */
export const requestFeedback = pgTable("request_feedback", {
  askId: uuid("ask_id").primaryKey().references(() => asks.id, { onDelete: "cascade" }),
  helpful: boolean("helpful").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});
