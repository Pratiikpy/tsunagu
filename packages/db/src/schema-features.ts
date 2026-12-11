/**
 * Tables for the product features added after the audits of 11 Dec (ADR-190 onwards): refunds,
 * group-order organizer tools, the activity list, club posts and optional email. Kept apart from
 * schema.ts so the money tables stay in one place; migrations from 0050.
 */
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { v7 as uuidv7 } from "uuid";
import { amount, blocks, campaignParticipants, images, mediaAssets, paymentRequests, users } from "./schema.js";

const id = () => uuid("id").primaryKey().$defaultFn(() => uuidv7());
const stamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
};

/**
 * A creator's full refund of one sale (ADR-190): a payment from her pocket to the payer's, carried
 * by `paymentRequestId` (purpose "refund"). Once that lands the sale reads "refunded" everywhere.
 */
export const refunds = pgTable("refunds", {
  id: id(),
  sourceRequestId: uuid("source_request_id").notNull().references(() => paymentRequests.id, { onDelete: "restrict" }),
  creatorUserId: uuid("creator_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  payerUserId: uuid("payer_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  /** What reaches the payer: everything they paid for the sale. */
  assetAmount: amount("asset_amount").notNull(),
  assetId: text("asset_id").notNull(),
  reason: text("reason"),
  /** The creator-to-payer payment currently carrying it; cleared when one fails, so it can be sent again. */
  paymentRequestId: uuid("payment_request_id").references(() => paymentRequests.id, { onDelete: "set null" }),
  paymentHash: text("payment_hash"),
  /** "sending" until the returning payment lands, then "paid". */
  status: text("status").notNull().default("sending"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  ...stamps,
}, (t) => [
  uniqueIndex("refunds_source_key").on(t.sourceRequestId),
  index("refunds_payer_idx").on(t.payerUserId),
  check("refunds_status", sql`${t.status} IN ('sending', 'paid')`),
  check("refunds_reason_length", sql`${t.reason} IS NULL OR char_length(${t.reason}) <= 200`),
]);

/**
 * What a joiner told the organizer when joining a group order (ADR-192): the option they picked
 * and where to reach or deliver to them, plus the organizer's shipping and the joiner's receipt.
 */
export const joinDetails = pgTable("join_details", {
  participantId: uuid("participant_id").primaryKey().references(() => campaignParticipants.id, { onDelete: "cascade" }),
  option: text("option"),
  contact: text("contact"),
  shippedAt: timestamp("shipped_at", { withTimezone: true }),
  shipNote: text("ship_note"),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  /** The organizer let this joiner go before the order filled. */
  releasedAt: timestamp("released_at", { withTimezone: true }),
  ...stamps,
}, (t) => [
  check("join_details_option_length", sql`${t.option} IS NULL OR char_length(${t.option}) <= 60`),
  check("join_details_contact_length", sql`${t.contact} IS NULL OR char_length(${t.contact}) <= 300`),
  check("join_details_ship_note_length", sql`${t.shipNote} IS NULL OR char_length(${t.shipNote}) <= 200`),
]);

/**
 * A person's own activity list (ADR-194): what happened to their money, newest first. Written once
 * per (user, kind, subject) beside the push, so a muted or missing device still has the record.
 */
export const activity = pgTable("activity", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  subject: text("subject").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  url: text("url").notNull(),
  readAt: timestamp("read_at", { withTimezone: true }),
  ...stamps,
}, (t) => [uniqueIndex("activity_once_key").on(t.userId, t.kind, t.subject), index("activity_user_created_idx").on(t.userId, t.createdAt)]);

/** A members-only post on a club (ADR-195): text, with an optional picture or encrypted file. */
export const clubPosts = pgTable("club_posts", {
  id: id(),
  blockId: uuid("block_id").notNull().references(() => blocks.id, { onDelete: "cascade" }),
  authorUserId: uuid("author_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  imageId: uuid("image_id").references(() => images.id, { onDelete: "set null" }),
  mediaAssetId: uuid("media_asset_id").references(() => mediaAssets.id, { onDelete: "set null" }),
  ...stamps,
}, (t) => [index("club_posts_block_idx").on(t.blockId, t.createdAt), index("club_posts_image_idx").on(t.imageId), check("club_posts_body_length", sql`char_length(${t.body}) BETWEEN 1 AND 4000`)]);

/** An email address a person chose to add (ADR-196), verified by a six-digit code. */
export const emailAddresses = pgTable("email_addresses", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  codeHash: text("code_hash"),
  codeExpiresAt: timestamp("code_expires_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  codesSent: integer("codes_sent").notNull().default(0),
  lastCodeAt: timestamp("last_code_at", { withTimezone: true }),
  ...stamps,
}, (t) => [check("email_addresses_length", sql`char_length(${t.email}) <= 254`)]);

/**
 * A tip the fan sent without their name (ADR-195): the creator's pocket still knows a payment came,
 * but her wall, overlay, supporters list and the receipt say "Someone".
 */
export const tipPrivacy = pgTable("tip_privacy", {
  paymentRequestId: uuid("payment_request_id").primaryKey().references(() => paymentRequests.id, { onDelete: "cascade" }),
  anonymous: boolean("anonymous").notNull().default(true),
  ...stamps,
});

/** Every email Tsunagu sent or tried to, and the dev transport's whole outbox. */
export const emailOutbox = pgTable("email_outbox", {
  id: id(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  toAddress: text("to_address").notNull(),
  subject: text("subject").notNull(),
  text: text("text").notNull(),
  transport: text("transport").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  error: text("error"),
  ...stamps,
}, (t) => [index("email_outbox_to_idx").on(t.toAddress, t.createdAt)]);
