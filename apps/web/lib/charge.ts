import "server-only";
import { and, count, eq, gt, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { formatAmount, hubSendRoom, platformFee, type AssetId } from "@tsunagu/core";
import { hashPool, paymentRequests, type pockets } from "@tsunagu/db";
import { isConnected } from "@tsunagu/payments";
import { quoteFor } from "./rates";
import { decryptToken, gateway, payments, pocketSettings, type ChainScript, type db as Db } from "./server";

type PocketRow = typeof pockets.$inferSelect;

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

type Tx = Parameters<Parameters<typeof Db.transaction>[0]>[0];

/** How long an instant charge stays payable by default. */
export const DEFAULT_CHARGE_TTL_MS = 3_600_000;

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
  description: string;
  idempotencyKey: string;
  /** How long the invoice stays payable; an hour unless the caller needs it shorter (app quotes). */
  ttlMs?: number;
  /** Only use a pooled hash that carries this sealed key (unlocks and chapters). */
  requireWrapFor?: string;
  /** What it is paid in; CKB unless the block is priced in RUSD. */
  asset?: AssetId;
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

/** How many unpaid payment requests one person may have open at once (docs/SECURITY.md §3.5). */
export const MAX_OPEN_REQUESTS_PER_PAYER = 20;

/** Refused because the payer already has too many payments under way. */
export class ChargeLimitError extends Error {
  constructor() { super(`You have ${MAX_OPEN_REQUESTS_PER_PAYER} payments waiting already. Let them finish, then try again.`); }
}

/**
 * Refused because the payee's pocket is open but every one of its payment hashes is in use: a burst
 * of payments arrived faster than the pocket tops its pool up (every few seconds). Retrying shortly works.
 */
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

/**
 * How long an unpaid join (a hold invoice) keeps its share of the creator's receiving room. A join's
 * invoice has to stay payable until the order's deadline, because Fiber releases a held payment when
 * its hold invoice expires (fiber-lib channel.rs: hold_expire_at = invoice timestamp + expiry); so its
 * expiry can't be shortened. The fan's pocket pays the moment the join is created, so a join that is
 * still unpaid after this window was abandoned, and it stops holding room (ADR-25). Should it be paid
 * later and no longer fit, the hub refuses to deliver it and the fan's money stays in their pocket.
 */
export const HOLD_ROOM_WINDOW_MS = 10 * 60_000;

/**
 * Check that a new payment of `amount` fits the payee's receiving room, counting every payment that
 * is promised but not yet in the hub's view of their channel (the hub's view only shrinks once a
 * payment arrives): instant requests while they are payable (until they expire), joins for
 * HOLD_ROOM_WINDOW_MS, and payments already sent but waiting at the hub for the payee to come back
 * (until they expire). Takes a per-payee lock for the rest of the transaction, so two payments asked
 * for at the same moment can't both be promised the same room. Throws ReceiveLimitError when it
 * doesn't fit.
 */
export async function reserveRoom(tx: Tx, payeeUserId: string, pocket: PocketRow, amount: bigint, asset: AssetId = "ckb"): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`receive:${pocket.id}:${asset}`}))`);
  const room = await roomLeft(tx, payeeUserId, pocket, asset);
  if (room === null) return; // The hub couldn't say: let the payment try, as before.
  if (amount > room) throw new ReceiveLimitError(room, asset);
}

/**
 * The most one new payment to this pocket can carry now: what the hub holds on its side of the
 * payee's channel, less every payment already promised to it (see reserveRoom). Null when the hub
 * couldn't say. Read without the lock it is a forecast for the screen (a settle-up names it before
 * the payer presses Pay); reserveRoom is what decides.
 */
export async function roomLeft(q: Tx | typeof Db, payeeUserId: string, pocket: PocketRow, asset: AssetId = "ckb"): Promise<bigint | null> {
  const limit = await receivable(pocket, asset);
  if (limit === null) return null;
  const helperFilter = pocket.role === "helper" ? eq(paymentRequests.payeePocketId, pocket.id) : isNull(paymentRequests.payeePocketId);
  const now = new Date();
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

export class PayeeBusyError extends Error {
  constructor() { super("Lots of payments are arriving right now. Try again in a few seconds."); }
}

/**
 * Create an instant payment request on one of the payee's pooled hashes, inside the caller's
 * transaction: claim the hash (skipping ones another buyer holds), create the hub invoice, record
 * the request. Returns null when the payee has no free hash, which means they must open Tsunagu.
 */
export async function createInstantCharge(tx: Tx, c: ChargeInput) {
  // Each request holds one of the payee's payment slots; a cap per payer stops one person from
  // exhausting a creator's slots with payments they never finish.
  if (c.payerUserId) {
    const [open] = await tx.select({ n: count() }).from(paymentRequests)
      .where(and(eq(paymentRequests.payerUserId, c.payerUserId), inArray(paymentRequests.status, ["open", "waiting"]), gt(paymentRequests.expiresAt, new Date())));
    if ((open?.n ?? 0) >= MAX_OPEN_REQUESTS_PER_PAYER) throw new ChargeLimitError();
  }
  const isHelper = c.payeePocket.role === "helper";
  // Fiber payments use the pool's ckb_hash secrets; the sha256 ones are kept for Lightning (PLAN 10.1).
  const filters: SQL[] = [eq(hashPool.userId, c.payeeUserId), isNull(hashPool.usedByRequestId), eq(hashPool.hashAlgorithm, "ckb_hash"), isHelper ? eq(hashPool.pocketId, c.payeePocket.id) : isNull(hashPool.pocketId)];
  if (c.requireWrapFor) filters.push(sql`${hashPool.wrappedKeys} ? ${c.requireWrapFor}`);
  const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool)
    .where(and(...filters)).orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
  // No hash: an away payee can't make more (the caller says so); an open pocket is only busy.
  if (!slot) { if (isConnected(c.payeePocket)) throw new PayeeBusyError(); return null; }
  const { fee, payeeAmount } = platformFee(c.price, pocketSettings.platformFeeBasisPoints);
  const asset = c.asset ?? "ckb";
  const udt = udtScriptFor(asset);
  await reserveRoom(tx, c.payeeUserId, c.payeePocket, payeeAmount, asset);
  const quote = await quoteFor();
  const invoice = (await gateway.tenant("new_invoice", [{
    amount: `0x${payeeAmount.toString(16)}`, currency: pocketSettings.invoiceCurrency, description: c.description.slice(0, 120), expiry: `0x${Math.round((c.ttlMs ?? DEFAULT_CHARGE_TTL_MS) / 1000).toString(16)}`,
    ...(udt ? { udt_type_script: udt } : {}), allow_trampoline_routing: true, final_expiry_delta: "0x5265c00", payment_hash: slot.hash, hash_algorithm: "ckb_hash",
  }], decryptToken(c.payeePocket.tokenCiphertext as string))) as { invoice_address: string };
  const [req] = await tx.insert(paymentRequests).values({
    payeeUserId: c.payeeUserId, payeePocketId: isHelper ? c.payeePocket.id : null, payerUserId: c.payerUserId, blockId: c.blockId, purpose: c.purpose, paymentHash: slot.hash,
    invoiceAddress: invoice.invoice_address, assetId: asset, assetAmount: payeeAmount, kind: "instant",
    expiresAt: new Date(Date.now() + (c.ttlMs ?? DEFAULT_CHARGE_TTL_MS)), platformFee: fee, idempotencyKey: c.idempotencyKey, quote,
  }).returning();
  if (!req) throw new Error("payment request insert returned nothing");
  await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
  return req;
}

/** After creating a charge to an absent receiver, put its runtime to sleep so the payment waits (T-16). */
export async function sleepIfAway(p: PocketRow): Promise<void> {
  if (isConnected(p)) return;
  await gateway.evictTenant(p.tenantId).then(() => payments.markEvicted(p.id)).catch(() => undefined);
}
