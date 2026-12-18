import "server-only";
import { and, eq, gt, inArray, or, sql, type SQL } from "drizzle-orm";
import { assetOf, hubSendRoom, isFinal, type AssetId } from "@tsunagu/core";
import { paymentRequests, type pockets } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { ChargeLimitError, createCharges, isConnected, PayeeBusyError, ReceiveLimitError, recordInstantCharge, roomLeftOf, type ChargeRequest } from "@tsunagu/payments";
import { quoteFor } from "./rates";
import { db, decryptToken, gateway, jsonError, log, payments, pocketSettings, type ChainScript } from "./server";

export {
  ChargeLimitError, DEFAULT_CHARGE_TTL_MS, HOLD_ROOM_WINDOW_MS, MAX_OPEN_REQUESTS_PER_PAYER, PayeeBusyError, ReceiveLimitError, SlotRetiredError,
  reserveRoom, retryOnRetiredSlot,
} from "@tsunagu/payments";
export type { ChargeRequest } from "@tsunagu/payments";

type PocketRow = typeof pockets.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Which of the payee's pockets should receive a sale right now: the main pocket on their phone,
 * or, while the phone is away and their always-on helper is connected, the helper. The helper is
 * what lets fans buy at any hour without the payment waiting for the creator.
 */
export async function receivingPocket(userId: string): Promise<PocketRow | null> {
  const main = await payments.activePocket(userId, "main");
  if (main && isConnected(main)) return main;
  const helper = await payments.activePocket(userId, "helper");
  if (helper?.tokenCiphertext && isConnected(helper)) return helper;
  return main;
}

/** Whether a payment to this person would land now, rather than wait for their pocket to come back. */
export async function receivingNow(userId: string): Promise<boolean> {
  const pocket = await receivingPocket(userId);
  return Boolean(pocket && isConnected(pocket));
}

/** Refused because the asset isn't available on this network (RUSD where none is configured). */
export class AssetUnavailableError extends Error {
  constructor(asset: AssetId = "rusd") { super(asset === "wbtc" ? "Lightning payments aren't available here yet. Nothing was taken." : "Payments in RUSD aren't available here yet. Nothing was taken."); }
}

/** The type script an invoice or channel carries for an asset: none for CKB. */
export function udtScriptFor(asset: AssetId): ChainScript | null {
  if (asset === "ckb") return null;
  const script = asset === "wbtc" ? pocketSettings.wbtc : pocketSettings.rusd;
  if (!script) throw new AssetUnavailableError(asset);
  return script;
}

function sameScript(a: ChainScript | null | undefined, b: ChainScript | null): boolean {
  if (!a || !b) return !a && !b;
  return a.code_hash === b.code_hash && a.hash_type === b.hash_type && a.args.toLowerCase() === b.args.toLowerCase();
}

/**
 * The most one new payment to this pocket can carry now, as a forecast for the screen (a settle-up
 * names it before the payer presses Pay): the hub's side of the payee's channel less every payment
 * already promised to it. Null when the hub couldn't say. It reads the hub, so it is never called
 * inside a transaction; reserveRoom, inside the charge's transaction, is what decides.
 */
export async function roomLeft(payeeUserId: string, pocket: PocketRow, asset: AssetId = "ckb"): Promise<bigint | null> {
  const limit = await receivable(pocket, asset);
  return limit === null ? null : roomLeftOf(db, payeeUserId, pocket, asset, limit);
}

/**
 * The most the payee can receive in one payment of an asset, from their own channel view: the
 * hub's side of their ready channel in that asset. Zero when they have no channel in it; null if the
 * hub couldn't say.
 */
export async function receivable(p: PocketRow, asset: AssetId = "ckb"): Promise<bigint | null> {
  if (!p.tokenCiphertext) return null;
  const script = udtScriptFor(asset);
  try {
    const { channels } = (await gateway.tenant("list_channels", [{}], decryptToken(p.tokenCiphertext))) as
      { channels: Array<{ state: { state_name: string }; remote_balance: string; received_tlc_balance?: string; funding_udt_type_script?: ChainScript | null }> };
    // Payments the hub has sent but the pocket not yet taken (held shares) are still inside the
    // hub's balance, yet the hub can't send them again: count only what is free (hubSendRoom).
    const ready = channels.filter((c) => c.state.state_name === "ChannelReady" && sameScript(c.funding_udt_type_script, script)).map((c) => hubSendRoom(c));
    return ready.length ? ready.reduce((a, b) => (a > b ? a : b)) : asset === "ckb" ? null : 0n;
  } catch {
    return null; // The hub couldn't say: let the payment try, as before.
  }
}

/**
 * Serialise one buyer's one-time purchase of one thing (an unlock, a chapter) for the rest of the
 * transaction, so two buys sent at the same moment can't both pass the "not bought yet" check.
 */
export async function lockPurchase(tx: Tx, buyerUserId: string, thing: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`purchase:${buyerUserId}:${thing}`}))`);
}

/** A request that still counts as a purchase: paid, on its way, or payable and not yet expired. */
export function liveOrPaid(now = new Date()): SQL {
  return or(inArray(paymentRequests.status, ["paid", "waiting", "held"]), and(eq(paymentRequests.status, "open"), gt(paymentRequests.expiresAt, now))) as SQL;
}

/** What a charge needs from outside the database, read before its transaction opens, so no hub call holds a lock. */
export interface ChargeContext {
  readonly limit: bigint | null;
  readonly quote: unknown;
  readonly connected: boolean;
}

/** Read the payee's receiving room and the current rates, before the charge's transaction. */
export async function chargeContext(pocket: PocketRow, asset: AssetId = "ckb"): Promise<ChargeContext> {
  udtScriptFor(asset); // refuse an asset this network doesn't carry before anything else
  const [limit, quote] = await Promise.all([receivable(pocket, asset), quoteFor()]);
  return { limit, quote, connected: isConnected(pocket) };
}

export interface ChargeInput {
  payeeUserId: string;
  /** The payee's pocket that receives it, from receivingPocket(). */
  payeePocket: PocketRow;
  /** Null for a payer outside Tsunagu, such as an app paying from its own Fiber node. */
  payerUserId: string | null;
  blockId: string | null;
  purpose: string;
  /** What the payer is shown and pays; the payee receives it less the network fee. */
  price: bigint;
  idempotencyKey: string;
  /** How long the invoice stays payable; an hour unless the caller needs it shorter (app quotes). */
  ttlMs?: number;
  /** Only use a pooled hash that carries this sealed key (unlocks and chapters). */
  requireWrapFor?: string;
  /** What it is paid in; CKB unless the block is priced in RUSD. */
  asset?: AssetId;
  /** What the attempt pays for: `invoice:<id>`, `membership:<id>` or `split_payout:<id>` (applied when it lands). */
  subject?: string;
  /** From chargeContext(), read before the transaction. */
  context: ChargeContext;
}

/**
 * Record an instant payment request on one of the payee's pooled hashes, inside the caller's
 * transaction and without calling the hub: check the payee's room under a per-pocket lock, claim a
 * hash (skipping ones another buyer holds), record the request. Returns null when the payee has no
 * free hash, which means they must open Tsunagu. After the commit, ensureInvoice() makes the invoice.
 */
export async function createInstantCharge(tx: Tx, c: ChargeInput): Promise<ChargeRequest | null> {
  return recordInstantCharge(tx, {
    payeeUserId: c.payeeUserId, payeePocket: c.payeePocket, payerUserId: c.payerUserId, blockId: c.blockId, purpose: c.purpose, price: c.price,
    idempotencyKey: c.idempotencyKey, asset: c.asset ?? "ckb", feeBasisPoints: pocketSettings.platformFeeBasisPoints, limit: c.context.limit,
    payeeConnected: c.context.connected, quote: c.context.quote,
    ...(c.ttlMs !== undefined ? { ttlMs: c.ttlMs } : {}), ...(c.requireWrapFor !== undefined ? { requireWrapFor: c.requireWrapFor } : {}),
    ...(c.subject !== undefined ? { subject: c.subject } : {}),
  });
}

const charges = createCharges({ db, gateway, log: (event, detail) => log.error(event, detail) });

/** A request whose hub invoice exists. */
export type IssuedRequest = ChargeRequest & { invoiceAddress: string };

/**
 * Give a recorded request its hub invoice, after its transaction committed. A request reused from an
 * earlier tap may still be waiting for its invoice; this finishes it. Throws SlotRetiredError (retry
 * with a fresh hash) or HubError (the hub refused), having failed the request in both cases.
 */
export async function ensureInvoice(req: ChargeRequest, description: string, finalExpiryDeltaMs?: number): Promise<IssuedRequest> {
  if (req.invoiceAddress) return { ...req, invoiceAddress: req.invoiceAddress };
  // Recorded, then failed before its invoice was made: it can never be paid.
  if (req.status !== "open") throw new ChargeFailedError();
  // The pocket the request was recorded for (a helper's, or the main pocket), not whichever receives now.
  const pocket = req.payeePocketId ? await payments.pocketById(req.payeePocketId) : await payments.activePocket(req.payeeUserId);
  if (!pocket?.tokenCiphertext) throw new ReceiveLimitError(0n, assetOf(req.assetId));
  const done = await charges.issueInvoice(req, {
    token: decryptToken(pocket.tokenCiphertext), description, currency: pocketSettings.invoiceCurrency, udt: udtScriptFor(assetOf(req.assetId)),
    ...(finalExpiryDeltaMs !== undefined ? { finalExpiryDeltaMs } : {}),
  });
  if (!done.invoiceAddress) throw new Error("payment request has no invoice");
  return { ...done, invoiceAddress: done.invoiceAddress };
}

/** Give up a recorded request that will not be offered after all, cancelling its hub invoice first if one was made. */
export async function abandonRecorded(req: ChargeRequest, reason: string): Promise<void> {
  const pocket = req.payeePocketId ? await payments.pocketById(req.payeePocketId) : await payments.activePocket(req.payeeUserId);
  if (!pocket?.tokenCiphertext) return;
  await charges.abandonRecorded(req, decryptToken(pocket.tokenCiphertext), reason);
}

/** A request recorded earlier whose invoice could not be made (the hub refused): nothing was taken. */
export class ChargeFailedError extends Error {
  constructor() { super("The network couldn't create this payment. Nothing was charged. Please try again."); }
}

/**
 * The answer every payment route gives for a charge that could not be started, or null when `e` is
 * not one of them (the route rethrows it). Nothing was ever taken in any of these cases.
 */
export function chargeErrorResponse(e: unknown, event: string): Response | null {
  if (e instanceof ChargeLimitError) return jsonError(429, e.message);
  if (e instanceof ReceiveLimitError || e instanceof AssetUnavailableError) return jsonError(409, e.message);
  if (e instanceof PayeeBusyError) return jsonError(503, e.message);
  if (e instanceof ChargeFailedError) return jsonError(502, e.message);
  if (e instanceof HubError) {
    log.error(event, { error: e.message });
    return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again.");
  }
  return null;
}

/** A double tap: the same request arrived twice at once and the other one stored it first (unique violation). */
export function isDuplicate(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err.code === "23505" || err.cause?.code === "23505";
}

/** After creating a charge to an absent receiver, put its runtime to sleep so the payment waits (T-16). */
export async function sleepIfAway(p: PocketRow): Promise<void> {
  if (isConnected(p)) return;
  await gateway.evictTenant(p.tenantId).then(() => payments.markEvicted(p.id)).catch(() => undefined);
}

/**
 * Before a new attempt replaces an earlier one for the same thing (a bill, a club month, a share):
 * give the earlier one up if its time has passed and the hub shows nothing of it on its way, with its
 * invoice cancelled so it can never land later. The server's clock alone never retires an attempt
 * (audit 05, P1-3). Runs outside any transaction: it reads and writes the hub.
 */
export async function retireLapsedAttempt(requestId: string | null | undefined): Promise<void> {
  if (!requestId) return;
  const [prev] = await db.select({ status: paymentRequests.status, expiresAt: paymentRequests.expiresAt }).from(paymentRequests).where(eq(paymentRequests.id, requestId));
  if (!prev || prev.status !== "open" || prev.expiresAt > new Date()) return;
  await payments.abandonUnpaid(requestId).catch(log.failed("lapsed_attempt_retire_failed", { requestId }));
}

/**
 * The earlier attempt for one thing (a bill, a club month, a share), read inside the caller's locked
 * transaction after retireLapsedAttempt ran: `reuse` while it can still be paid or is already on its
 * way (never charge twice), `on_its_way` when it is past its time yet not given up (the hub still
 * showed something of it), or null when there is none or it is finished.
 */
export async function priorAttempt(tx: Tx, requestId: string | null | undefined): Promise<{ kind: "reuse" | "on_its_way"; req: typeof paymentRequests.$inferSelect } | null> {
  if (!requestId) return null;
  const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, requestId));
  if (!prev || isFinal(prev.status)) return null;
  return { kind: prev.status !== "open" || prev.expiresAt > new Date() ? "reuse" : "on_its_way", req: prev };
}

/** What every instant-charge route answers: the request, its invoice and hash, what the payer pays, in what. */
export function chargeBody(req: { id: string; invoiceAddress: string | null; paymentHash: string; assetAmount: bigint; platformFee: bigint; assetId: string }, extra: Record<string, unknown> = {}) {
  return { id: req.id, invoice: req.invoiceAddress, paymentHash: req.paymentHash, price: (req.assetAmount + req.platformFee).toString(), payAsset: req.assetId, ...extra };
}
