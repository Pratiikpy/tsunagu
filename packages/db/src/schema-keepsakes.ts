/**
 * Owned receipts kept on chain (PLAN 10.4): the creator's Spore cluster, each keepsake, what happened
 * to it and the one-time challenges a holder signs. Split from schema.ts to keep that file under the
 * size ceiling (audit 05, P3-1); migrations are unchanged (0036).
 */
import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { v7 as uuidv7 } from "uuid";
import { amount, paymentRequests, users } from "./schema.js";

const id = () => uuid("id").primaryKey().$defaultFn(() => uuidv7());
const stamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
};

// ---- Owned receipts: keepsakes on chain (PLAN 10.4) ----

/**
 * A creator's Spore cluster, which every keepsake of hers is minted into. Tsunagu's issuer key owns
 * it, so no keepsake can join it without Tsunagu's signature, and Tsunagu signs only paid receipts.
 */
export const keepsakeClusters = pgTable("keepsake_clusters", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "restrict" }),
  network: text("network").notNull(),
  clusterId: text("cluster_id").notNull(),
  txHash: text("tx_hash").notNull(),
  /** "pending" until the creating transaction is committed, then "live"; "failed" if it was rejected. */
  status: text("status").notNull().default("pending"),
  ...stamps,
}, (t) => [
  check("keepsake_clusters_status", sql`${t.status} IN ('pending', 'live', 'failed')`),
  check("keepsake_clusters_network", sql`${t.network} IN ('dev', 'testnet', 'mainnet')`),
]);

/**
 * One paid receipt kept on chain. The chain is the truth for who holds it and whether it still
 * exists; this row links the receipt to its Spore and remembers what was minted.
 */
export const keepsakes = pgTable("keepsakes", {
  id: id(),
  paymentRequestId: uuid("payment_request_id").notNull().references(() => paymentRequests.id, { onDelete: "restrict" }),
  /** The buyer, who minted it. Whoever holds it now is read from the chain. */
  ownerUserId: uuid("owner_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  creatorUserId: uuid("creator_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  kind: text("kind").notNull(),
  network: text("network").notNull(),
  /** "preparing" (a proxy cell reserved), "minting" (sent), "live", "melted", or "failed". */
  status: text("status").notNull().default("preparing"),
  /** The Spore content (hex) and the text its item hash is taken over. */
  content: text("content").notNull(),
  itemDescriptor: text("item_descriptor").notNull(),
  /** The CKB the Spore locks, in shannons. */
  capacity: amount("capacity").notNull(),
  /** The lock the buyer asked to receive it under (JSON script). */
  buyerLock: jsonb("buyer_lock").notNull(),
  /** The issuer's proxy cell this mint spends, reserved until `proxyReservedUntil`. */
  proxyOutPoint: text("proxy_out_point"),
  proxyReservedUntil: timestamp("proxy_reserved_until", { withTimezone: true }),
  sporeId: text("spore_id"),
  mintTxHash: text("mint_tx_hash"),
  /** An unlock's payment secret, sealed with TOKEN_KEY, handed only to whoever proves they hold it. */
  secretCiphertext: text("secret_ciphertext"),
  /** A membership keepsake: the end of the month it paid for. */
  validUntil: timestamp("valid_until", { withTimezone: true }),
  /** The last transaction sent for it through Tsunagu (mint, gift or melt) and what it was. */
  lastTxHash: text("last_tx_hash"),
  lastAction: text("last_action"),
  ...stamps,
}, (t) => [
  uniqueIndex("keepsakes_request_key").on(t.paymentRequestId),
  uniqueIndex("keepsakes_spore_key").on(t.sporeId),
  index("keepsakes_creator_idx").on(t.creatorUserId),
  index("keepsakes_status_proxy_idx").on(t.status, t.proxyReservedUntil),
  // One mint at a time per proxy cell: two reservations of the same outpoint can't both be live (audit 05, P2-5).
  uniqueIndex("keepsakes_live_proxy_key").on(t.proxyOutPoint).where(sql`${t.proxyOutPoint} IS NOT NULL AND ${t.status} IN ('preparing', 'minting')`),
  check("keepsakes_kind", sql`${t.kind} IN ('unlock', 'membership', 'edition')`),
  check("keepsakes_status", sql`${t.status} IN ('preparing', 'minting', 'live', 'melted', 'failed')`),
  check("keepsakes_network", sql`${t.network} IN ('dev', 'testnet', 'mainnet')`),
  check("keepsakes_last_action", sql`${t.lastAction} IS NULL OR ${t.lastAction} IN ('mint', 'gift', 'melt')`),
]);

/** Everything that happened to a keepsake through Tsunagu: mints, gifts, melts and holder opens. */
export const keepsakeEvents = pgTable("keepsake_events", {
  id: id(),
  keepsakeId: uuid("keepsake_id").notNull().references(() => keepsakes.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  txHash: text("tx_hash"),
  /** The holder's lock args at the time. */
  holderArgs: text("holder_args"),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("keepsake_events_keepsake_idx").on(t.keepsakeId),
  check("keepsake_events_action", sql`${t.action} IN ('mint', 'gift', 'melt', 'open', 'refused')`),
]);

/** One-time challenges a holder signs to prove they hold a keepsake. Used once, within minutes. */
export const keepsakeChallenges = pgTable("keepsake_challenges", {
  id: id(),
  keepsakeId: uuid("keepsake_id").notNull().references(() => keepsakes.id, { onDelete: "cascade" }),
  nonce: text("nonce").notNull(),
  message: text("message").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("keepsake_challenges_nonce_key").on(t.nonce)]);
