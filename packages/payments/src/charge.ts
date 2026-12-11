/**
 * Instant charges in two phases (audit 05, P1-1 and P2-3).
 *
 * 1. `recordInstantCharge`, inside the caller's transaction and with no hub I/O: claim one of the
 *    payee's pooled hashes, check the payee's receiving room under a per-pocket lock, and record the
 *    request without an invoice. The slot is tied to the request in the same commit, so a rollback
 *    returns the slot untouched: nothing was made at the hub yet.
 * 2. `issueInvoice`, after the commit and outside any transaction: create the hub invoice on that
 *    hash and attach it. It is idempotent: when the hub already holds an invoice on the hash (a
 *    double tap, a lost response) and it matches the request, it is adopted; when it does not match
 *    (a slot poisoned before this fix), the request fails, the slot stays retired, and the caller is
 *    told to take a fresh one (`SlotRetiredError`).
 *
 * The hub's view of the payee's room is read before the transaction (`limit`), so no advisory lock
 * or pooled connection is held across a hub call.
 */
import { and, count, eq, gt, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { formatAmount, MAX_OPEN_HOLDS_PER_CREATOR, platformFee, type AssetId } from "@tsunagu/core";
import { auditLog, campaignParticipants, hashPool, paymentRequests, type pockets, type schema } from "@tsunagu/db";
import { HubError, type Gateway } from "@tsunagu/gateway";

type Db = NodePgDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type PocketRow = typeof pockets.$inferSelect;
export type ChargeRequest = typeof paymentRequests.$inferSelect;

/** A CKB script as Fiber's RPC takes it. */
export interface HubScript { code_hash: string; hash_type: string; args: string }

/** How many unpaid payment requests one person may have open at once (docs/SECURITY.md §3.5). */
export const MAX_OPEN_REQUESTS_PER_PAYER = 20;
/** How long an instant charge stays payable by default. */
export const DEFAULT_CHARGE_TTL_MS = 3_600_000;
/**
 * How long an unpaid join (a hold invoice) keeps its share of the creator's receiving room (ADR-25):
 * the fan's pocket pays the moment the join is created, so one still unpaid after this was abandoned.
 */
export const HOLD_ROOM_WINDOW_MS = 10 * 60_000;
/** Fiber's final_expiry_delta for an instant sale: one day, in ms (hex). */
const INSTANT_FINAL_EXPIRY_DELTA = "0x5265c00";
/** The least time a new invoice is made for; a request with less left is retired instead. */
const MIN_INVOICE_TTL_S = 30;

/** Refused because the payer already has too many payments under way. */
export class ChargeLimitError extends Error {
  constructor(message = `You have ${MAX_OPEN_REQUESTS_PER_PAYER} payments waiting already. Let them finish, then try again.`) { super(message); }
}

/** The payee's pocket is open but every one of its hashes is in use right now; retrying shortly works. */
export class PayeeBusyError extends Error {
  constructor() { super("Lots of payments are arriving right now. Try again in a few seconds."); }
}

/**
 * The hash this request was given already carried a different invoice at the hub, so it can never be
 * paid. The request is failed and the hash retired; a fresh attempt takes the next one.
 */
export class SlotRetiredError extends PayeeBusyError {}

/**
 * The payee's pocket can't take this much in one payment: what they can receive is what the hub
 * holds on its side of their pocket. Refused before anything is charged, with the limit named.
 */
export class ReceiveLimitError extends Error {
  constructor(public readonly limit: bigint, asset: AssetId = "ckb") {
    super(limit > 0n
      ? `This can't be received in one payment right now: the most this pocket can take at once is ${formatAmount(limit, asset)}. Choose a smaller amount; nothing was taken.`
      : asset === "ckb" ? "This pocket can't receive payments right now. Nothing was taken; try again later."
      : `This pocket can't receive ${formatAmount(0n, asset).split(" ")[1]} yet. Nothing was taken.`);
  }
}

export interface RecordChargeInput {
  payeeUserId: string;
  payeePocket: PocketRow;
  payerUserId: string | null;
  blockId: string | null;
  purpose: string;
  /** What the payer is shown and pays; the payee receives it less the platform fee. */
  price: bigint;
  idempotencyKey: string;
  ttlMs?: number;
  /** Only use a pooled hash that carries this sealed key (unlocks and chapters). */
  requireWrapFor?: string;
  asset: AssetId;
  feeBasisPoints: number;
  /** The hub's view of what the payee's pocket can receive in this asset, read before the transaction; null when it couldn't say. */
  limit: bigint | null;
  /** What the attempt pays for, when one thing can be paid by several attempts (see payment_requests.subject). */
  subject?: string;
  /** The pocket is connected now: an empty pool then means busy, not away. */
  payeeConnected: boolean;
  quote: unknown;
}

/**
 * Serialise every promise of receiving room to one pocket in one asset for the rest of the
 * transaction, then refuse when `amount` does not fit what is left of `limit`.
 */
export async function reserveRoom(tx: Tx, payeeUserId: string, pocket: PocketRow, amount: bigint, asset: AssetId, limit: bigint | null): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`receive:${pocket.id}:${asset}`}))`);
  if (limit === null) return; // The hub couldn't say: let the payment try, as before.
  const room = await roomLeftOf(tx, payeeUserId, pocket, asset, limit);
  if (amount > room) throw new ReceiveLimitError(room, asset);
}

/**
 * What is left of `limit` after every payment already promised to this pocket: instant requests
 * while payable, joins for HOLD_ROOM_WINDOW_MS, and payments waiting at the hub until they expire.
 */
export async function roomLeftOf(q: Tx | Db, payeeUserId: string, pocket: PocketRow, asset: AssetId, limit: bigint, now = new Date()): Promise<bigint> {
  const helperFilter = pocket.role === "helper" ? eq(paymentRequests.payeePocketId, pocket.id) : isNull(paymentRequests.payeePocketId);
  const promised = or(
    eq(paymentRequests.status, "waiting"),
    and(eq(paymentRequests.status, "open"), eq(paymentRequests.kind, "instant")),
    and(eq(paymentRequests.status, "open"), eq(paymentRequests.kind, "hold"), gt(paymentRequests.createdAt, new Date(now.getTime() - HOLD_ROOM_WINDOW_MS))),
  );
  const [pending] = await q.select({ sum: sql<string | null>`sum(${paymentRequests.assetAmount})` }).from(paymentRequests)
    .where(and(eq(paymentRequests.payeeUserId, payeeUserId), helperFilter, eq(paymentRequests.assetId, asset), promised, gt(paymentRequests.expiresAt, now)));
  const room = limit - BigInt(pending?.sum ?? 0);
  return room > 0n ? room : 0n;
}

/**
 * How many payments one signed-in payer may start in a minute (audit 05, P3-3). Each start reads the
 * hub and claims one of a creator's payment slots, and payments that finish at once don't count
 * toward the open cap, so a loop of tiny paid tips could otherwise hammer the hub. Thirty a minute is
 * far past any person buying chapters or tipping during a stream.
 */
export const MAX_REQUESTS_PER_PAYER_PER_MINUTE = 30;

/** Refused because one payer started too many payments in the last minute. */
export class ChargeRateError extends ChargeLimitError {
  constructor() { super("That's a lot of payments in a minute. Wait a moment, then try again. Nothing was taken."); }
}

/**
 * Refuse when one payer already has MAX_OPEN_REQUESTS_PER_PAYER payments under way (docs/SECURITY.md
 * §3.5), or started MAX_REQUESTS_PER_PAYER_PER_MINUTE in the last minute, finished or not. The routes
 * answer either with 429 (both are a ChargeLimitError). Uses the payer's index on payment_requests.
 */
export async function assertPayerCap(tx: Tx, payerUserId: string | null): Promise<void> {
  if (!payerUserId) return;
  const [n] = await tx.select({
    open: sql<number>`count(*) filter (where ${inArray(paymentRequests.status, ["open", "waiting"])} and ${gt(paymentRequests.expiresAt, new Date())})::int`,
    recent: sql<number>`count(*) filter (where ${gt(paymentRequests.createdAt, new Date(Date.now() - 60_000))})::int`,
  }).from(paymentRequests).where(and(eq(paymentRequests.payerUserId, payerUserId),
    or(inArray(paymentRequests.status, ["open", "waiting"]), gt(paymentRequests.createdAt, new Date(Date.now() - 60_000)))));
  if ((n?.recent ?? 0) >= MAX_REQUESTS_PER_PAYER_PER_MINUTE) throw new ChargeRateError();
  if ((n?.open ?? 0) >= MAX_OPEN_REQUESTS_PER_PAYER) throw new ChargeLimitError();
}

/** Refused because the creator's pocket already has as many held payments as it can safely carry. */
export class HoldLimitError extends Error {
  constructor() { super(`${MAX_OPEN_HOLDS_PER_CREATOR} payments are already waiting in this creator's pocket, the most it can carry at once. Nothing was taken; try again once an order finishes.`); }
}

/**
 * How many held payments one creator carries now, counted the way a place is counted: money held,
 * money waiting at the hub for her, and joins asked for in the last HOLD_ROOM_WINDOW_MS whose payment
 * may still arrive. Each is a TLC in her channel while it lasts (Fiber allows 125 in flight).
 */
export async function openHoldCount(tx: Tx | Db, payeeUserId: string, now = new Date()): Promise<number> {
  const [n] = await tx.select({ n: count() }).from(paymentRequests).where(and(
    eq(paymentRequests.payeeUserId, payeeUserId), eq(paymentRequests.kind, "hold"),
    or(inArray(paymentRequests.status, ["held", "waiting"]),
      and(eq(paymentRequests.status, "open"), gt(paymentRequests.createdAt, new Date(now.getTime() - HOLD_ROOM_WINDOW_MS)), gt(paymentRequests.expiresAt, now))),
  ));
  return n?.n ?? 0;
}

/**
 * The per-creator cap on held payments (LLD §9: at most MAX_OPEN_HOLDS_PER_CREATOR), checked when a
 * hold is taken, for every kind of order, inside the transaction that records it. Call it after
 * reserveRoom, whose per-pocket lock serialises every hold to that creator (audit 05, P1-2).
 */
export async function assertHoldRoom(tx: Tx, payeeUserId: string): Promise<void> {
  if ((await openHoldCount(tx, payeeUserId)) >= MAX_OPEN_HOLDS_PER_CREATOR) throw new HoldLimitError();
}

/**
 * Phase 1: claim a pooled hash and record the request, with no hub call. Returns null when the payee
 * has no free hash and is away (they must open Tsunagu); throws PayeeBusyError when she is connected.
 */
export async function recordInstantCharge(tx: Tx, c: RecordChargeInput): Promise<ChargeRequest | null> {
  await assertPayerCap(tx, c.payerUserId);
  const isHelper = c.payeePocket.role === "helper";
  const { fee, payeeAmount } = platformFee(c.price, c.feeBasisPoints);
  // Room first: refusing a sale that doesn't fit must not claim a hash.
  await reserveRoom(tx, c.payeeUserId, c.payeePocket, payeeAmount, c.asset, c.limit);
  // Fiber payments use the pool's ckb_hash secrets; the sha256 ones are kept for Lightning (PLAN 10.1).
  const filters: SQL[] = [eq(hashPool.userId, c.payeeUserId), isNull(hashPool.usedByRequestId), eq(hashPool.hashAlgorithm, "ckb_hash"), isHelper ? eq(hashPool.pocketId, c.payeePocket.id) : isNull(hashPool.pocketId)];
  if (c.requireWrapFor) filters.push(sql`${hashPool.wrappedKeys} ? ${c.requireWrapFor}`);
  const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool)
    .where(and(...filters)).orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
  if (!slot) { if (c.payeeConnected) throw new PayeeBusyError(); return null; }
  const ttl = c.ttlMs ?? DEFAULT_CHARGE_TTL_MS;
  const [req] = await tx.insert(paymentRequests).values({
    payeeUserId: c.payeeUserId, payeePocketId: isHelper ? c.payeePocket.id : null, payerUserId: c.payerUserId, blockId: c.blockId, purpose: c.purpose, paymentHash: slot.hash,
    invoiceAddress: null, assetId: c.asset, assetAmount: payeeAmount, kind: "instant",
    expiresAt: new Date(Date.now() + ttl), platformFee: fee, idempotencyKey: c.idempotencyKey, quote: c.quote, subject: c.subject ?? null,
  }).returning();
  if (!req) throw new Error("payment request insert returned nothing");
  await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
  return req;
}

export interface IssueInput {
  /** The payee pocket's decrypted tenant token. */
  token: string;
  description: string;
  currency: string;
  udt: HubScript | null;
  /** The final expiry delta (ms): required for a hold (what its join returned to the payer); one day for an instant sale unless given. */
  finalExpiryDeltaMs?: number;
}

interface HubInvoice { invoice_address: string; status?: string; invoice?: { amount?: string | null; data?: { attrs?: unknown[] } } }

/** Whether an invoice carries a token (Fiber serialises its udt_script attribute as a hex string). */
function carriesToken(inv: HubInvoice): boolean | null {
  const attrs = inv.invoice?.data?.attrs;
  if (attrs === undefined) return null;
  return attrs.some((a) => typeof a === "object" && a !== null && "udt_script" in a);
}

/**
 * Does the hub's invoice on this hash say what the request says: still open, the same amount, and
 * the same kind of asset (a token or plain CKB)? Anything else is a spoiled hash.
 */
export function invoiceMatches(inv: HubInvoice, req: Pick<ChargeRequest, "assetAmount">, udt: HubScript | null): boolean {
  if (inv.status !== "Open") return false;
  if (inv.invoice?.amount === undefined || inv.invoice.amount === null) return false;
  let amount: bigint;
  try { amount = BigInt(inv.invoice.amount); } catch { return false; }
  if (amount !== req.assetAmount) return false;
  const token = carriesToken(inv);
  return token === null || token === (udt !== null);
}

export function createCharges(deps: { db: Db; gateway: Gateway; log?: (event: string, detail: Record<string, unknown>) => void }) {
  const { db, gateway } = deps;
  const log = deps.log ?? (() => undefined);

  /** Attach the invoice address, unless another writer attached one first; returns the row as stored. */
  async function attach(req: ChargeRequest, address: string): Promise<ChargeRequest> {
    const [row] = await db.update(paymentRequests).set({ invoiceAddress: address })
      .where(and(eq(paymentRequests.id, req.id), isNull(paymentRequests.invoiceAddress))).returning();
    if (row) return row;
    const [current] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, req.id));
    if (!current) throw new Error("payment request vanished");
    return current;
  }

  /**
   * The request can never be paid: fail it with the reason (its hash stays retired). Only a request
   * with no invoice yet, unless `issued` is set: then the caller has cancelled its hub invoice first.
   */
  async function retire(req: ChargeRequest, reason: string, evidence: unknown, issued = false): Promise<void> {
    await db.transaction(async (tx) => {
      // Its idempotency key is freed for the fresh attempt, so a repeat of the same tap finds that one.
      const moved = await tx.update(paymentRequests).set({ status: "failed", idempotencyKey: sql`${paymentRequests.idempotencyKey} || ':retired:' || ${paymentRequests.id}` })
        .where(and(eq(paymentRequests.id, req.id), eq(paymentRequests.status, "open"), issued ? undefined : isNull(paymentRequests.invoiceAddress))).returning({ id: paymentRequests.id });
      if (!moved.length) return;
      // A join recorded with it holds no place now.
      await tx.update(campaignParticipants).set({ status: "failed" })
        .where(and(eq(campaignParticipants.paymentRequestId, req.id), eq(campaignParticipants.status, "joining")));
      await tx.insert(auditLog).values({ actor: "charge", action: "payment_status", subject: `payment_request:${req.id}`,
        before: { status: "open" }, after: { status: "failed", reason }, hubEvidence: evidence as object });
    });
  }

  /** Read the hub's invoice on this hash, or null when there is none (or the hub couldn't say). */
  async function existing(req: ChargeRequest, token: string): Promise<HubInvoice | null> {
    return (await gateway.tenant("get_invoice", [{ payment_hash: req.paymentHash }], token).catch(() => null)) as HubInvoice | null;
  }

  /**
   * Phase 2: make sure the request has its hub invoice. Never inside a transaction. Throws
   * SlotRetiredError when the hash was spoiled (try again with a fresh one), or HubError when the hub
   * refused; in both cases the request is failed, so it never holds room or the payer's slot again.
   */
  async function issueInvoice(req: ChargeRequest, input: IssueInput): Promise<ChargeRequest> {
    if (req.invoiceAddress) return req;
    // Never make an invoice for a request whose time is (nearly) up: the expiry sweep may already
    // count it as gone. A fresh attempt takes a fresh hash instead.
    const ttlS = Math.round((req.expiresAt.getTime() - Date.now()) / 1000);
    if (ttlS < MIN_INVOICE_TTL_S) {
      await retire(req, "its time ran out before its invoice was made", null);
      throw new SlotRetiredError();
    }
    if (req.kind === "hold" && !input.finalExpiryDeltaMs) throw new Error("a hold invoice needs its final expiry delta");
    try {
      // A hold's final expiry delta is the one its join returned to the payer (LLD §6.4); an instant
      // sale's is one day. The hash algorithm is the request's own: pool secrets use ckb_hash, a
      // fan's hold secret sha256.
      const finalExpiryDelta = input.finalExpiryDeltaMs !== undefined ? `0x${input.finalExpiryDeltaMs.toString(16)}` : INSTANT_FINAL_EXPIRY_DELTA;
      const made = (await gateway.tenant("new_invoice", [{
        amount: `0x${req.assetAmount.toString(16)}`, currency: input.currency, description: input.description.slice(0, 120), expiry: `0x${ttlS.toString(16)}`,
        ...(input.udt ? { udt_type_script: input.udt } : {}), allow_trampoline_routing: true, final_expiry_delta: finalExpiryDelta,
        payment_hash: req.paymentHash, hash_algorithm: req.hashAlgorithm,
      }], input.token)) as { invoice_address: string };
      return await attach(req, made.invoice_address);
    } catch (e) {
      // A lost answer, a double tap, or a hash that carried an invoice before: the hub knows which.
      const inv = await existing(req, input.token);
      if (inv?.invoice_address && invoiceMatches(inv, req, input.udt)) return attach(req, inv.invoice_address);
      if (inv) {
        log("charge_slot_retired", { requestId: req.id, status: inv.status ?? null });
        await retire(req, "hash already carried another invoice", { invoice: inv });
        throw new SlotRetiredError();
      }
      // No invoice exists: the hub refused (or never got it). The hash is kept retired regardless.
      await retire(req, "hub refused the invoice", { error: String(e) });
      throw e instanceof HubError ? e : new HubError("bad_response", String(e));
    }
  }

  /**
   * Give up a request recorded by this server that will not be offered to anyone (a step after its
   * invoice failed): its hub invoice, if made, is cancelled first so nothing can land on it later.
   * When the cancel can't be confirmed the request is left open for the reconciler and expiry sweep.
   */
  async function abandonRecorded(req: ChargeRequest, token: string, reason: string): Promise<void> {
    const [now] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, req.id));
    if (!now || now.status !== "open") return;
    if (now.invoiceAddress) {
      try {
        await gateway.tenant("cancel_invoice", [{ payment_hash: now.paymentHash }], token);
      } catch (e) {
        log("charge_abandon_cancel_failed", { requestId: now.id, error: String(e) });
        return;
      }
    }
    await retire(now, reason, null, Boolean(now.invoiceAddress));
  }

  return { issueInvoice, abandonRecorded };
}

export type Charges = ReturnType<typeof createCharges>;

/**
 * Run one charge attempt again when its hash turned out to be spoiled: each attempt takes a fresh
 * hash, so at most `tries` spoiled hashes are skipped before the payer is asked to try again.
 */
export async function retryOnRetiredSlot<T>(attempt: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await attempt(); } catch (e) {
      if (!(e instanceof SlotRetiredError) || i >= tries) throw e;
    }
  }
}
