/**
 * Tsunagu's database (LLD §3). Money columns are exact integers in the asset's smallest unit,
 * stored as numeric(39, 0) so a u128 fits, and read back as bigint. No row is trusted for a
 * money status on its own: payment status changes carry the hub read that justified them
 * (`audit_log.hub_evidence`).
 */
import { sql } from "drizzle-orm";
import {
  boolean, check, customType, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { v7 as uuidv7 } from "uuid";

/** An exact amount in an asset's smallest unit (shannons for CKB). */
export const amount = customType<{ data: bigint; driverData: string }>({
  dataType: () => "numeric(39, 0)",
  toDriver: (value) => value.toString(),
  fromDriver: (value) => BigInt(value),
});

const id = () => uuid("id").primaryKey().$defaultFn(() => uuidv7());
const stamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
};

// ---- 3.1 Identity ----

export const users = pgTable("users", {
  id: id(),
  handle: text("handle"),
  displayName: text("display_name").notNull().default(""),
  bio: text("bio").notNull().default(""),
  /** The character the creator picked as their picture (AVATARS in @tsunagu/core). */
  avatar: text("avatar").notNull().default("bunny"),
  theme: text("theme").notNull().default("washi"),
  /** Notification preferences (Settings → Notifications): groups turned off, quiet hours, time zone. */
  notifyPrefs: jsonb("notify_prefs"),
  /**
   * Why this is a test account, left out of the operator's numbers (TEST_ACCOUNT_REASONS in
   * @tsunagu/core: "suite", "handle" or "operator"); null for a real person.
   */
  testAccount: text("test_account"),
  ...stamps,
}, (t) => [
  uniqueIndex("users_handle_key").on(t.handle),
  check("users_test_account", sql`${t.testAccount} IS NULL OR ${t.testAccount} IN ('suite', 'handle', 'operator')`),
  check("users_handle_format", sql`${t.handle} IS NULL OR ${t.handle} ~ '^[a-z0-9_]{3,30}$'`),
  check("users_avatar", sql`${t.avatar} IN ('bunny', 'mochi', 'cat', 'sprout', 'drop')`),
]);

/**
 * Public pictures a creator uploads for their page: shop photos and unlock covers. The bytes live
 * in the media store under the row's id; only WebP and JPEG are kept, re-encoded in the browser
 * (and covers blurred there) before upload.
 */
export const images = pgTable("images", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  mime: text("mime").notNull(),
  bytes: integer("bytes").notNull(),
  ...stamps,
}, (t) => [
  index("images_user_idx").on(t.userId),
  check("images_mime", sql`${t.mime} IN ('image/webp', 'image/jpeg')`),
]);

export const passkeys = pgTable("passkeys", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  credentialId: text("credential_id").notNull(),
  publicKey: text("public_key").notNull(),
  signCount: integer("sign_count").notNull().default(0),
  transports: jsonb("transports").$type<string[]>().notNull().default([]),
  label: text("label").notNull().default(""),
  ...stamps,
}, (t) => [uniqueIndex("passkeys_credential_id_key").on(t.credentialId), index("passkeys_user_idx").on(t.userId)]);

/** Signed-in sessions. Only a SHA-256 of the cookie token is stored. */
export const sessions = pgTable("sessions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ...stamps,
}, (t) => [uniqueIndex("sessions_token_key").on(t.tokenHash), index("sessions_user_idx").on(t.userId)]);

/** One-time WebAuthn challenges (5 minutes). Consumed on first use. */
export const webauthnChallenges = pgTable("webauthn_challenges", {
  id: id(),
  challenge: text("challenge").notNull(),
  purpose: text("purpose").notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ...stamps,
}, (t) => [uniqueIndex("webauthn_challenges_challenge_key").on(t.challenge), check("webauthn_challenges_purpose", sql`${t.purpose} IN ('register', 'login', 'step_up')`)]);

/**
 * A signed-in person's recent passkey check with user verification (audit 06, M1 and M2). Attaching a
 * pocket and saving a recovery kit need one; a session cookie alone never does. Only the token's
 * SHA-256 is stored.
 */
export const stepUpGrants = pgTable("step_up_grants", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** The session it was made in: signing out (or the session ending) ends the grant with it. */
  sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ...stamps,
}, (t) => [uniqueIndex("step_up_grants_token_key").on(t.tokenHash), index("step_up_grants_user_idx").on(t.userId), index("step_up_grants_session_idx").on(t.sessionId)]);

export const pocketRole = pgEnum("pocket_role", ["main", "helper"]);
export const pocketStatus = pgEnum("pocket_status", ["active", "closing", "closed"]);

export const pockets = pgTable("pockets", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  role: pocketRole("role").notNull().default("main"),
  rootSignerPubkey: text("root_signer_pubkey").notNull(),
  tenantId: text("tenant_id").notNull(),
  /** Encrypted at rest. It cannot move funds without the user's signatures. */
  tokenCiphertext: text("token_ciphertext"),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
  status: pocketStatus("status").notNull().default("active"),
  /** Last time the pocket talked to the hub through us. Decides the T-16 eviction rule. */
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  /** When the worker put this idle pocket's hub runtime to sleep; cleared when it talks again. */
  tenantEvictedAt: timestamp("tenant_evicted_at", { withTimezone: true }),
  /** Lost-phone recovery in progress (ADR-14): the channel closed, its balance and the destination's starting capacity. */
  recovery: jsonb("recovery").$type<{ channelId: string; balance: string; baseline: string; closedAt: number; destination?: { code_hash: string; hash_type: string; args: string }; held?: string; heldUntil?: number;
    /** Once finished (ADR-35): what the settlement paid the destination, and whether that was less than the free balance. */
    arrived?: string; short?: boolean;
    /**
     * Every channel being recovered when the pocket also had a token channel: each one's balance and
     * the destination's starting holding in that channel's units (plain CKB only for the CKB channel,
     * so the token payout's cell doesn't count as CKB), and whether its money has arrived.
     */
    channels?: Array<{ channelId: string; destination: { code_hash: string; hash_type: string; args: string }; udtTypeScript: { code_hash: string; hash_type: string; args: string } | null; balance: string; baseline: string; held?: string; heldUntil?: number; done?: boolean; arrived?: string; short?: boolean }> }>(),
  ...stamps,
}, (t) => [
  uniqueIndex("pockets_root_key").on(t.rootSignerPubkey), uniqueIndex("pockets_tenant_key").on(t.tenantId),
  // One working pocket per role: the phone's main pocket, and at most one always-on helper.
  uniqueIndex("pockets_user_role_active_key").on(t.userId, t.role).where(sql`${t.status} = 'active'`),
]);

/**
 * Every time the hub put its own tokens into a pocket's channel (audit 06, M3; ADR-121): what is
 * counted against the per-account and per-day caps on the hub's liquidity.
 */
export const hubContributions = pgTable("hub_contributions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  pocketId: uuid("pocket_id").references(() => pockets.id, { onDelete: "set null" }),
  token: text("token").notNull(),
  temporaryChannelId: text("temporary_channel_id").notNull(),
  amount: amount("amount").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("hub_contributions_channel_key").on(t.temporaryChannelId),
  index("hub_contributions_user_idx").on(t.userId, t.token, t.createdAt),
  index("hub_contributions_created_idx").on(t.createdAt),
  check("hub_contributions_amount_positive", sql`${t.amount} > 0`),
  check("hub_contributions_token", sql`${t.token} IN ('ckb', 'rusd', 'wbtc')`),
]);

/** ADR-14: the newest encrypted recovery kit per pocket. Ciphertext only. */
export const pocketKits = pgTable("pocket_kits", {
  pocketId: uuid("pocket_id").primaryKey().references(() => pockets.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  iv: text("iv").notNull(),
  ciphertext: text("ciphertext").notNull(),
  ...stamps,
}, (t) => [check("pocket_kits_version_nonnegative", sql`${t.version} >= 0`)]);

// ---- 3.2 Pages and blocks ----

export const blockType = pgEnum("block_type", [
  "tip", "shop_item", "unlock", "metered", "membership", "group_order", "goal", "ask", "invoice", "api_access",
]);
export const blockStatus = pgEnum("block_status", ["draft", "live", "hidden", "archived"]);

export const blocks = pgTable("blocks", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: blockType("type").notNull(),
  position: integer("position").notNull(),
  status: blockStatus("status").notNull().default("draft"),
  title: text("title").notNull().default(""),
  config: jsonb("config").notNull().default({}),
  priceMinor: amount("price_minor"),
  currency: text("currency"),
  ...stamps,
}, (t) => [index("blocks_user_position_idx").on(t.userId, t.position)]);

export const mediaAssets = pgTable("media_assets", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  blockId: uuid("block_id").references(() => blocks.id, { onDelete: "set null" }),
  kind: text("kind").notNull(),
  storageKey: text("storage_key").notNull(),
  contentKeyId: text("content_key_id").notNull(),
  /** The content key sealed under the creator's own wrapping key (LLD §6.5); the server cannot open it. */
  creatorWrap: text("creator_wrap"),
  mime: text("mime"),
  fileName: text("file_name"),
  bytes: integer("bytes").notNull(),
  durationMs: integer("duration_ms"),
  chapterIndex: integer("chapter_index"),
  ...stamps,
});

export const splitRules = pgTable("split_rules", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  blockId: uuid("block_id").references(() => blocks.id, { onDelete: "cascade" }),
  recipients: jsonb("recipients").$type<Array<{ user_id: string; basis_points: number }>>().notNull(),
  ...stamps,
}, (t) => [uniqueIndex("split_rules_block_key").on(t.blockId)]);

// ---- 3.3 Payments ----

export const paymentKind = pgEnum("payment_kind", ["instant", "hold"]);
export const paymentStatus = pgEnum("payment_status", ["open", "waiting", "held", "paid", "refunded", "expired", "failed"]);

export const paymentRequests = pgTable("payment_requests", {
  id: id(),
  payeeUserId: uuid("payee_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  /** The payee's pocket that receives it (null: their main pocket). A helper receives while they're away. */
  payeePocketId: uuid("payee_pocket_id").references(() => pockets.id, { onDelete: "set null" }),
  payerUserId: uuid("payer_user_id").references(() => users.id, { onDelete: "set null" }),
  blockId: uuid("block_id").references(() => blocks.id, { onDelete: "set null" }),
  purpose: text("purpose").notNull(),
  /** For a pay-per-request API call: when the paid call was served. Each payment buys one call. */
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  /** For an app's quote: a hash of the asking client's address, so one client can't hold every quote. */
  requesterKey: text("requester_key"),
  paymentHash: text("payment_hash").notNull(),
  /** `ckb_hash` for pool secrets; `sha256` for group-order holds, whose secret the fan made. */
  hashAlgorithm: text("hash_algorithm").notNull().default("ckb_hash"),
  /** Null between recording the request and the hub making its invoice (two-phase charge, audit 05 P1-1). */
  invoiceAddress: text("invoice_address"),
  assetId: text("asset_id").notNull(),
  assetAmount: amount("asset_amount").notNull(),
  quote: jsonb("quote"),
  kind: paymentKind("kind").notNull(),
  status: paymentStatus("status").notNull().default("open"),
  holdDeadlineAt: timestamp("hold_deadline_at", { withTimezone: true }),
  /**
   * When the hub first read this payment's money as committed to the payee (held, or paid), set in
   * the same transaction as that move. A hold that never got this far was never part of its order.
   */
  heldAt: timestamp("held_at", { withTimezone: true }),
  lockExpiresAt: timestamp("lock_expires_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  platformFee: amount("platform_fee").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  /**
   * What this payment attempt pays for, when one thing can be paid by several attempts in turn: a bill
   * (`invoice:<id>`), a club month (`membership:<id>`) or a split share (`split_payout:<id>`). Each
   * attempt is applied to its subject when it lands, whichever attempt the subject points at now
   * (audit 05, P1-3), so a payment that lands late is never lost.
   */
  subject: text("subject"),
  /** When the reconciler reads this request next (null: as soon as it can). Backs off as a request ages (audit 05, P2-2). */
  nextCheckAt: timestamp("next_check_at", { withTimezone: true }),
  ...stamps,
}, (t) => [
  uniqueIndex("payment_requests_hash_key").on(t.paymentHash),
  index("payment_requests_subject_idx").on(t.subject).where(sql`${t.subject} IS NOT NULL`),
  check("payment_requests_subject_format", sql`${t.subject} IS NULL OR ${t.subject} ~ '^(invoice|membership|split_payout):[0-9a-f-]{36}$'`),
  uniqueIndex("payment_requests_idempotency_key").on(t.payerUserId, t.idempotencyKey),
  // A payer outside Tsunagu (an app, a Lightning fan) has no payer id: its keys are unique on their own (audit 05, P2-15).
  uniqueIndex("payment_requests_anonymous_idempotency_key").on(t.idempotencyKey).where(sql`${t.payerUserId} IS NULL`),
  // The reconciler reads open requests oldest-touched first, every 30 s (audit 05, P2-2, P2-14).
  index("payment_requests_open_updated_idx").on(t.updatedAt).where(sql`${t.status} IN ('open', 'waiting', 'held')`),
  index("payment_requests_open_next_check_idx").on(t.nextCheckAt).where(sql`${t.status} IN ('open', 'waiting', 'held')`),
  index("payment_requests_block_idx").on(t.blockId),
  check("payment_requests_hash_algorithm", sql`${t.hashAlgorithm} IN ('ckb_hash', 'sha256')`),
  check("payment_requests_purpose", sql`${t.purpose} IN ('tip', 'shop_item', 'unlock', 'invoice', 'membership', 'group_order', 'goal', 'ask', 'split_payout', 'metered', 'settle_up', 'api_call', 'refund')`),
  index("payment_requests_payee_status_idx").on(t.payeeUserId, t.status),
  check("payment_requests_amount_positive", sql`${t.assetAmount} > 0`),
  check("payment_requests_fee_nonnegative", sql`${t.platformFee} >= 0`),
  check("payment_requests_hold_deadline", sql`${t.kind} = 'instant' OR ${t.holdDeadlineAt} IS NOT NULL`),
]);

export const hashPool = pgTable("hash_pool", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  paymentHash: text("payment_hash").notNull(),
  /** The pocket that holds this hash's secret (null: the user's main pocket, as before helpers). */
  pocketId: uuid("pocket_id").references(() => pockets.id, { onDelete: "cascade" }),
  wrappedKeys: jsonb("wrapped_keys"),
  /** `ckb_hash` for Fiber payments; `sha256` for Lightning payments, which the CCH needs (PLAN 10.1). */
  hashAlgorithm: text("hash_algorithm").notNull().default("ckb_hash"),
  usedByRequestId: uuid("used_by_request_id").references(() => paymentRequests.id, { onDelete: "set null" }),
  ...stamps,
}, (t) => [uniqueIndex("hash_pool_hash_key").on(t.paymentHash), index("hash_pool_unused_idx").on(t.userId).where(sql`${t.usedByRequestId} IS NULL`),
  check("hash_pool_hash_algorithm", sql`${t.hashAlgorithm} IN ('ckb_hash', 'sha256')`)]);

export const messages = pgTable("messages", {
  id: id(),
  paymentRequestId: uuid("payment_request_id").notNull().references(() => paymentRequests.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  /** The fan's choice: a private note is never shown publicly, whoever asks (audit 06 follow-up, N4). */
  public: boolean("public").notNull().default(true),
  /** Set when the creator takes a public note off her wall; cleared when she shows it again. */
  hiddenAt: timestamp("hidden_at", { withTimezone: true }),
  shownAt: timestamp("shown_at", { withTimezone: true }),
  /** The creator's public reply, shown under the note on the wall and the receipt. */
  reply: text("reply"),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  ...stamps,
}, (t) => [uniqueIndex("messages_request_key").on(t.paymentRequestId), check("messages_length", sql`char_length(${t.body}) <= 280`),
  check("messages_reply_length", sql`${t.reply} IS NULL OR char_length(${t.reply}) BETWEEN 1 AND 280`)]);

export const receipts = pgTable("receipts", {
  id: id(),
  paymentRequestId: uuid("payment_request_id").notNull().references(() => paymentRequests.id, { onDelete: "restrict" }),
  publicSlug: text("public_slug").notNull(),
  payerLabel: text("payer_label").notNull(),
  payeeHandle: text("payee_handle").notNull(),
  summary: jsonb("summary").notNull(),
  ...stamps,
}, (t) => [uniqueIndex("receipts_request_key").on(t.paymentRequestId), uniqueIndex("receipts_slug_key").on(t.publicSlug)]);

export const payoutStatus = pgEnum("payout_status", ["pending", "paid", "failed"]);

export const splitPayouts = pgTable("split_payouts", {
  id: id(),
  sourceRequestId: uuid("source_request_id").notNull().references(() => paymentRequests.id, { onDelete: "restrict" }),
  recipientUserId: uuid("recipient_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  /** The recipient's share, in basis points, as it was when the source payment landed. */
  basisPoints: integer("basis_points").notNull(),
  assetAmount: amount("asset_amount").notNull(),
  /** The owner-to-recipient payment currently carrying this share. */
  paymentRequestId: uuid("payment_request_id").references(() => paymentRequests.id, { onDelete: "set null" }),
  paymentHash: text("payment_hash"),
  status: payoutStatus("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  ...stamps,
}, (t) => [uniqueIndex("split_payouts_source_recipient_key").on(t.sourceRequestId, t.recipientUserId), index("split_payouts_request_idx").on(t.paymentRequestId)]);

// ---- 3.4 Money that waits ----

export const campaignKind = pgEnum("campaign_kind", ["group_order", "goal", "ask"]);
export const campaignStatus = pgEnum("campaign_status", ["draft", "open", "filled", "settling", "partial", "complete", "closing", "refunded"]);
export const participantStatus = pgEnum("participant_status", ["joining", "held", "paid", "refunded", "failed"]);

export const campaigns = pgTable("campaigns", {
  id: id(),
  blockId: uuid("block_id").notNull().references(() => blocks.id, { onDelete: "restrict" }),
  kind: campaignKind("kind").notNull(),
  targetCount: integer("target_count"),
  targetAmount: amount("target_amount"),
  unitPriceMinor: amount("unit_price_minor"),
  deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
  status: campaignStatus("status").notNull().default("draft"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  closedReason: text("closed_reason"),
  /** ADR-5: the oracle's public key O and the nonce point R it pre-committed for this order. */
  oraclePubkey: text("oracle_pubkey"),
  oracleNonce: text("oracle_nonce"),
  /** The creator's pledge public key C; fans encrypt their secrets to it. */
  creatorPledgeKey: text("creator_pledge_key"),
  /** The oracle's signature that the order filled; with C's secret it opens each pledge. */
  attestation: jsonb("attestation"),
  ...stamps,
}, (t) => [
  check("campaigns_deadline_window", sql`${t.deadlineAt} <= ${t.createdAt} + interval '13 days'`),
  // At most as many places as a creator's pocket can hold at once (MAX_OPEN_HOLDS_PER_CREATOR; audit 05, P2-16).
  check("campaigns_target_range", sql`${t.targetCount} IS NULL OR (${t.targetCount} BETWEEN 2 AND 60)`),
  check("campaigns_group_order_target", sql`${t.kind} <> 'group_order' OR ${t.targetCount} IS NOT NULL`),
  check("campaigns_goal_target", sql`${t.kind} <> 'goal' OR ${t.targetAmount} IS NOT NULL`),
  index("campaigns_status_idx").on(t.status),
  index("campaigns_block_idx").on(t.blockId),
]);

export const campaignParticipants = pgTable("campaign_participants", {
  id: id(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "restrict" }),
  payerUserId: uuid("payer_user_id").references(() => users.id, { onDelete: "set null" }),
  paymentRequestId: uuid("payment_request_id").notNull().references(() => paymentRequests.id, { onDelete: "restrict" }),
  quantity: integer("quantity").notNull().default(1),
  /** Always set explicitly: a new enum value cannot be a default in the migration that adds it. */
  status: participantStatus("status").notNull(),
  /** The fan's pledge: their secret, encrypted so only C plus the oracle's signature opens it. */
  pledge: jsonb("pledge").notNull(),
  /** Set when the pledge did not open to its hash: a proof anyone can check. */
  blame: jsonb("blame"),
  ...stamps,
}, (t) => [uniqueIndex("campaign_participants_request_key").on(t.paymentRequestId), check("campaign_participants_quantity", sql`${t.quantity} >= 1`),
  index("campaign_participants_campaign_idx").on(t.campaignId),
  // One live place per person per order: two joins at the same moment can't both hold money.
  uniqueIndex("campaign_participants_one_live_key").on(t.campaignId, t.payerUserId)
    .where(sql`${t.payerUserId} IS NOT NULL AND ${t.status} IN ('joining', 'held', 'paid')`)]);

export const asks = pgTable("asks", {
  id: id(),
  blockId: uuid("block_id").notNull().references(() => blocks.id, { onDelete: "restrict" }),
  payerUserId: uuid("payer_user_id").references(() => users.id, { onDelete: "set null" }),
  /** The ask's one-person hold (ADR-5): the oracle signs once the answer is posted. */
  campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "restrict" }),
  paymentRequestId: uuid("payment_request_id").references(() => paymentRequests.id, { onDelete: "restrict" }),
  /** question, commission or booking (core RequestKind). */
  kind: text("kind").notNull().default("question"),
  question: text("question").notNull(),
  answer: text("answer"),
  /** Booking: the session's start. */
  slotAt: timestamp("slot_at", { withTimezone: true }),
  /** Commission: the delivered file, readable only by the asker and the creator. */
  deliveryAssetId: uuid("delivery_asset_id").references(() => mediaAssets.id, { onDelete: "set null" }),
  /** Commission: the file key wrapped under the asker's hold secret (known to them once paid). */
  deliveryWrap: text("delivery_wrap"),
  answerDeadlineAt: timestamp("answer_deadline_at", { withTimezone: true }).notNull(),
  answeredAt: timestamp("answered_at", { withTimezone: true }),
  /** The creator said they can't do it; the hold is given back. */
  declinedAt: timestamp("declined_at", { withTimezone: true }),
  status: text("status").notNull().default("open"),
  ...stamps,
}, (t) => [
  uniqueIndex("asks_request_key").on(t.paymentRequestId),
  index("asks_campaign_idx").on(t.campaignId),
  check("asks_status", sql`${t.status} IN ('open', 'answered', 'declined')`),
  check("asks_kind_valid", sql`${t.kind} in ('question', 'commission', 'booking')`),
  check("asks_booking_has_slot", sql`(${t.kind} = 'booking') = (${t.slotAt} is not null)`),
  index("asks_block_slot_idx").on(t.blockId, t.slotAt),
]);

// ---- Page visits (Stats) ----

/**
 * Visits to a creator's public pages, counted per day and per referring site. No visitor data:
 * no address, no cookie, no device; only the count and the referrer's host name.
 */
export const pageVisits = pgTable("page_visits", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  day: text("day").notNull(),
  source: text("source").notNull(),
  visits: integer("visits").notNull().default(0),
  ...stamps,
}, (t) => [uniqueIndex("page_visits_day_source_key").on(t.userId, t.day, t.source), check("page_visits_day_format", sql`${t.day} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`)]);

// ---- Notifications (Web Push) ----

/** A browser's push subscription for a person (one per browser or device). */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  failures: integer("failures").notNull().default(0),
  ...stamps,
}, (t) => [uniqueIndex("push_subscriptions_endpoint_key").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)]);

/** Every notification sent, once per person, kind and subject, so nothing is sent twice. */
export const notificationLog = pgTable("notification_log", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  subject: text("subject").notNull(),
  delivered: integer("delivered").notNull().default(0),
  /**
   * "sent" (a device took it), "retry" (every device failed for a reason that may pass; sent again
   * at `retryAt`), "failed" (gave up, or every device refused it for good), "muted" (its group was
   * off when it was due: dropped, never sent later), "no_device" (the person has no subscription).
   */
  outcome: text("outcome").notNull().default("sent"),
  attempts: integer("attempts").notNull().default(1),
  retryAt: timestamp("retry_at", { withTimezone: true }),
  ...stamps,
}, (t) => [uniqueIndex("notification_log_once_key").on(t.userId, t.kind, t.subject)]);

// ---- 3.5 Other features ----

export const memberships = pgTable("memberships", {
  id: id(),
  blockId: uuid("block_id").notNull().references(() => blocks.id, { onDelete: "restrict" }),
  memberUserId: uuid("member_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  /** "active" while the member renews; "cancelled" once they stop (perks last to the paid month's end). */
  status: text("status").notNull().default("active"),
  /** End of the last paid month; null until the first payment lands. */
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  /** How many months have been paid in total. */
  monthsPaid: integer("months_paid").notNull().default(0),
  /** The join or renewal payment under way, applied once when it is paid. */
  renewalRequestId: uuid("renewal_request_id").references(() => paymentRequests.id, { onDelete: "set null" }),
  ...stamps,
}, (t) => [
  uniqueIndex("memberships_block_member_key").on(t.blockId, t.memberUserId),
  check("memberships_status", sql`${t.status} IN ('active', 'cancelled')`),
  check("memberships_months_paid", sql`${t.monthsPaid} >= 0`),
  index("memberships_member_idx").on(t.memberUserId),
]);

export const shopOrders = pgTable("shop_orders", {
  id: id(),
  blockId: uuid("block_id").notNull().references(() => blocks.id, { onDelete: "restrict" }),
  buyerUserId: uuid("buyer_user_id").references(() => users.id, { onDelete: "set null" }),
  paymentRequestId: uuid("payment_request_id").notNull().references(() => paymentRequests.id, { onDelete: "restrict" }),
  quantity: integer("quantity").notNull().default(1),
  /** The delivery option the buyer chose, copied with its fee so later edits don't change the order. */
  delivery: jsonb("delivery"),
  /** What the buyer wrote: where to send it, or anything the creator should know. */
  deliveryNote: text("delivery_note"),
  fulfilmentStatus: text("fulfilment_status").notNull().default("new"),
  /** What the creator wrote on sending (a tracking number, a meeting place). */
  sentNote: text("sent_note"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  ...stamps,
}, (t) => [uniqueIndex("shop_orders_request_key").on(t.paymentRequestId), index("shop_orders_block_idx").on(t.blockId), check("shop_orders_fulfilment", sql`${t.fulfilmentStatus} IN ('new', 'sent', 'received')`),
  check("shop_orders_quantity", sql`${t.quantity} >= 1`)]);

export const invoices = pgTable("invoices", {
  id: id(),
  issuerUserId: uuid("issuer_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  /** Per-issuer running number, shown as TSG-B-0001. */
  number: integer("number").notNull(),
  /** The unguessable part of the pay link; whoever holds the link can see and pay the invoice. */
  slug: text("slug").notNull(),
  clientLabel: text("client_label").notNull(),
  clientContact: text("client_contact"),
  title: text("title").notNull(),
  lines: jsonb("lines").notNull(),
  note: text("note"),
  total: amount("total").notNull(),
  /** What the invoice is paid in: "ckb" or "rusd" (amounts in either asset's base units). */
  assetId: text("asset_id").notNull().default("ckb"),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  paymentRequestId: uuid("payment_request_id").references(() => paymentRequests.id, { onDelete: "set null" }),
  payerUserId: uuid("payer_user_id").references(() => users.id, { onDelete: "set null" }),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  status: text("status").notNull().default("open"),
  ...stamps,
}, (t) => [
  uniqueIndex("invoices_slug_key").on(t.slug),
  index("invoices_request_idx").on(t.paymentRequestId),
  uniqueIndex("invoices_issuer_number_key").on(t.issuerUserId, t.number),
  check("invoices_status", sql`${t.status} IN ('open', 'paid', 'void')`),
  check("invoices_asset", sql`${t.assetId} IN ('ckb', 'rusd')`),
]);

export const auditLog = pgTable("audit_log", {
  id: id(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  subject: text("subject").notNull(),
  before: jsonb("before"),
  after: jsonb("after"),
  /** The hub RPC result that justified a money status change. */
  hubEvidence: jsonb("hub_evidence"),
  ...stamps,
}, (t) => [index("audit_log_subject_idx").on(t.subject)]);

// ---- Settle-up (LLD §3, F_SettleUp) ----

/** A shared tab among friends: a trip, a flat, a dinner club. Joined by its invite link. */
export const ledgers = pgTable("ledgers", {
  id: id(),
  ownerUserId: uuid("owner_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  /** The unguessable part of the invite link. */
  inviteSlug: text("invite_slug").notNull(),
  ...stamps,
}, (t) => [uniqueIndex("ledgers_invite_key").on(t.inviteSlug)]);

export const ledgerMembers = pgTable("ledger_members", {
  id: id(),
  ledgerId: uuid("ledger_id").notNull().references(() => ledgers.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  ...stamps,
}, (t) => [uniqueIndex("ledger_members_key").on(t.ledgerId, t.userId), index("ledger_members_user_idx").on(t.userId)]);

export const ledgerEntries = pgTable("ledger_entries", {
  id: id(),
  ledgerId: uuid("ledger_id").notNull().references(() => ledgers.id, { onDelete: "cascade" }),
  paidByUserId: uuid("paid_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdByUserId: uuid("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  description: text("description").notNull(),
  amount: amount("amount").notNull(),
  /** Member user ids sharing it equally. */
  sharedBy: jsonb("shared_by").$type<string[]>().notNull(),
  ...stamps,
}, (t) => [index("ledger_entries_ledger_idx").on(t.ledgerId), check("ledger_entries_amount_positive", sql`${t.amount} > 0`)]);

/** A real payment from one member to another that clears part of the tab. */
export const ledgerSettlements = pgTable("ledger_settlements", {
  id: id(),
  ledgerId: uuid("ledger_id").notNull().references(() => ledgers.id, { onDelete: "cascade" }),
  fromUserId: uuid("from_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  toUserId: uuid("to_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  /** What clears the tab: the amount the receiver gets plus the network fee the payer covers. */
  amount: amount("amount").notNull(),
  paymentRequestId: uuid("payment_request_id").notNull().references(() => paymentRequests.id, { onDelete: "restrict" }),
  ...stamps,
}, (t) => [uniqueIndex("ledger_settlements_request_key").on(t.paymentRequestId), index("ledger_settlements_ledger_idx").on(t.ledgerId),
  check("ledger_settlements_amount_positive", sql`${t.amount} > 0`)]);

/**
 * Who opened a story's free first chapter while it was free. Turning "first chapter free" off
 * withdraws its key from new listeners only; these people keep it (ADR-42; QA area C, finding 7).
 */
export const freeChapterListeners = pgTable("free_chapter_listeners", {
  id: id(),
  blockId: uuid("block_id").notNull().references(() => blocks.id, { onDelete: "cascade" }),
  mediaAssetId: uuid("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** The chapter's content key as it was published free: what they opened, kept for them. */
  contentKey: text("content_key").notNull(),
  ...stamps,
}, (t) => [uniqueIndex("free_chapter_listeners_key").on(t.mediaAssetId, t.userId)]);

/** Which chapter (media asset) a pay-per-chapter payment bought. */
export const chapterPurchases = pgTable("chapter_purchases", {
  id: id(),
  paymentRequestId: uuid("payment_request_id").notNull().references(() => paymentRequests.id, { onDelete: "restrict" }),
  mediaAssetId: uuid("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "restrict" }),
  buyerUserId: uuid("buyer_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  ...stamps,
}, (t) => [uniqueIndex("chapter_purchases_request_key").on(t.paymentRequestId), index("chapter_purchases_buyer_idx").on(t.buyerUserId, t.mediaAssetId)]);

// ---- Pay with Bitcoin Lightning (PLAN 10.1) ----

/**
 * A Lightning checkout: the CCH's order behind one payment request. A fan with any Lightning
 * wallet pays it, with no account, so the fan's page reaches it with an access key only it holds
 * (stored here as a SHA-256 hash). The request itself is an ordinary instant request in wBTC on one
 * of the creator's sha256 pool hashes, reconciled like every other.
 */
export const lightningOrders = pgTable("lightning_orders", {
  paymentRequestId: uuid("payment_request_id").primaryKey().references(() => paymentRequests.id, { onDelete: "cascade" }),
  /** SHA-256 (hex) of the access key the fan's page holds; the key itself is never stored. */
  accessKeyHash: text("access_key_hash").notNull(),
  /** A hash of the paying client's address, so one client can't hold every Lightning request. */
  clientKey: text("client_key").notNull(),
  /** The Lightning invoice the fan pays (BOLT11), from the CCH. */
  bolt11: text("bolt11").notNull(),
  /** What the fan pays in sats, the CCH's fee included. */
  amountSats: amount("amount_sats").notNull(),
  feeSats: amount("fee_sats").notNull(),
  /** The CCH order's last status read (Pending, IncomingAccepted, OutgoingInFlight, OutgoingSuccess, Success, Failed). */
  cchStatus: text("cch_status").notNull().default("Pending"),
  /** When the CCH was first seen holding the fan's Lightning payment. */
  fanPaidAt: timestamp("fan_paid_at", { withTimezone: true }),
  /** The price in the block's own asset, for the receipt: "5 RUSD" became these sats. */
  priceAsset: text("price_asset").notNull(),
  priceAmount: amount("price_amount").notNull(),
  ...stamps,
}, (t) => [index("lightning_orders_client_idx").on(t.clientKey)]);

/**
 * A creator's take-out to a Lightning invoice (`send_btc`): her pocket pays the CCH's Fiber invoice
 * in wBTC and the CCH pays her Lightning invoice in BTC, on the same payment hash.
 */
export const lightningPayouts = pgTable("lightning_payouts", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  paymentHash: text("payment_hash").notNull(),
  /** The creator's own Lightning invoice (BOLT11) that receives the BTC. */
  destination: text("destination").notNull(),
  /** The CCH's Fiber invoice her pocket pays, in wBTC. */
  fiberInvoice: text("fiber_invoice").notNull(),
  /** Sats her Lightning wallet receives. */
  amountSats: amount("amount_sats").notNull(),
  /** The CCH's fee, paid from her wBTC on top of the amount. */
  feeSats: amount("fee_sats").notNull(),
  cchStatus: text("cch_status").notNull().default("Pending"),
  ...stamps,
}, (t) => [uniqueIndex("lightning_payouts_hash_key").on(t.paymentHash), index("lightning_payouts_user_idx").on(t.userId)]);
// ---- Getting started (PLAN 10.2) ----

/**
 * Where one person is in the guided start (make a wallet, get CKB, open the pocket), kept so they
 * resume where they left. The wallet is the one that will fill their pocket: its address is public
 * and is read only for its balance. The faucet claim is remembered so one account asks for test
 * money once per retry window, not on every tap.
 */
export const onboarding = pgTable("onboarding", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  network: text("network").notNull(),
  walletKind: text("wallet_kind"),
  walletAddress: text("wallet_address"),
  faucetClaimedAt: timestamp("faucet_claimed_at", { withTimezone: true }),
  /** The faucet's own id for the claim. */
  faucetClaimId: text("faucet_claim_id"),
  ...stamps,
}, (t) => [
  check("onboarding_network", sql`${t.network} IN ('dev', 'testnet', 'mainnet')`),
  check("onboarding_wallet_kind", sql`${t.walletKind} IS NULL OR ${t.walletKind} IN ('joyid', 'test-key', 'dev-funder')`),
]);

/**
 * Every step of the guided start a person reached, finished or failed at, for the operator's
 * drop-off by step (PLAN 10.3). "reached" and "done" are kept once per person and step; every
 * failure is kept, with a short reason in our own words (never a raw error).
 */
export const onboardingEvents = pgTable("onboarding_events", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  step: text("step").notNull(),
  outcome: text("outcome").notNull(),
  network: text("network").notNull(),
  detail: text("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("onboarding_events_step", sql`${t.step} IN ('started', 'wallet', 'money', 'pocket', 'faucet', 'balance')`),
  check("onboarding_events_outcome", sql`${t.outcome} IN ('reached', 'done', 'failed')`),
  check("onboarding_events_network", sql`${t.network} IN ('dev', 'testnet', 'mainnet')`),
  uniqueIndex("onboarding_events_once").on(t.userId, t.step, t.outcome).where(sql`${t.outcome} <> 'failed'`),
  index("onboarding_events_step_idx").on(t.step, t.outcome),
]);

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
