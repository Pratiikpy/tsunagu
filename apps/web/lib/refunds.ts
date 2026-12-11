import "server-only";
import { eq, inArray } from "drizzle-orm";
import { assetOf, refundQuote, refundRefusal, type AssetId } from "@tsunagu/core";
import { lightningOrders, paymentRequests, receipts, refunds, users } from "@tsunagu/db";
import { receivingPocket } from "./charge";
import { db, payments, pocketSettings } from "./server";

/** A sale's refund as its creator and its payer see it (ADR-190). */
export interface RefundView {
  sourceRequestId: string;
  /** "none": not refunded; "sending": on its way to the payer; "paid": landed. */
  state: "none" | "sending" | "paid";
  /** What the payer gets back, what leaves the creator's pocket, and the return fee, in `assetId`. */
  toPayer: string; fromCreator: string; returnFee: string; creatorCost: string;
  assetId: AssetId;
  /** The returning payment's hash, once one exists: the payer's pocket proves it arrived. */
  paymentHash: string | null;
  paidAt: string | null;
  reason: string | null;
  /** Why the creator can't refund this one now, or null. Only filled for the creator. */
  refusal: string | null;
  payerName: string;
  /** The returning payment's receipt, once it landed. */
  receiptSlug: string | null;
  /** What the sale was for ("unlock", "metered", "shop_item"…), so the panel says what a refund changes. */
  purpose: string;
}

/**
 * The refund of one sale, or null when the sale is not this person's to see. The creator gets the
 * refusal reason; the payer gets the state and the returning payment's hash.
 */
export async function refundView(sourceRequestId: string, viewerId: string): Promise<RefundView | null> {
  if (!/^[0-9a-f-]{36}$/.test(sourceRequestId)) return null;
  const [src] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, sourceRequestId));
  if (!src || (src.payeeUserId !== viewerId && src.payerUserId !== viewerId)) return null;
  const [r] = await db.select().from(refunds).where(eq(refunds.sourceRequestId, src.id));
  // A refund on its way: read the hub so the state is current when the page opens.
  if (r?.status === "sending" && r.paymentRequestId) await payments.reconcile(r.paymentRequestId).catch(() => null);
  const [fresh] = r ? await db.select().from(refunds).where(eq(refunds.id, r.id)) : [];
  // Asked for but not yet paid by her pocket: not on its way, so the payer is not told it is.
  const [carrier] = fresh?.paymentRequestId ? await db.select({ status: paymentRequests.status }).from(paymentRequests).where(eq(paymentRequests.id, fresh.paymentRequestId)) : [];
  const moving = fresh?.status === "paid" || carrier?.status === "waiting" || carrier?.status === "held" || carrier?.status === "paid";
  const [ln] = await db.select({ id: lightningOrders.paymentRequestId }).from(lightningOrders).where(eq(lightningOrders.paymentRequestId, src.id));
  const [payer] = src.payerUserId ? await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, src.payerUserId)) : [];
  const payerPocket = src.payerUserId ? await receivingPocket(src.payerUserId) : null;
  const quote = refundQuote(src.assetAmount, src.platformFee, pocketSettings.platformFeeBasisPoints);
  const isCreator = src.payeeUserId === viewerId;
  const refusal = isCreator ? refundRefusal({
    purpose: src.purpose, status: src.status, payerUserId: src.payerUserId, payerHasPocket: Boolean(payerPocket?.tokenCiphertext),
    paidAt: src.updatedAt, alreadyRefunding: fresh?.status === "paid" || moving, lightning: Boolean(ln),
  }) : null;
  const [receipt] = fresh?.status === "paid" && fresh.paymentRequestId
    ? await db.select({ slug: receipts.publicSlug }).from(receipts).where(eq(receipts.paymentRequestId, fresh.paymentRequestId)) : [];
  return {
    sourceRequestId: src.id,
    state: fresh?.status === "paid" ? "paid" : moving ? "sending" : "none",
    toPayer: quote.toPayer.toString(), fromCreator: quote.fromCreator.toString(), returnFee: quote.returnFee.toString(), creatorCost: quote.creatorCost.toString(),
    assetId: assetOf(src.assetId), paymentHash: moving ? fresh?.paymentHash ?? null : null, paidAt: fresh?.paidAt?.toISOString() ?? null, reason: fresh?.reason ?? null,
    refusal, payerName: payer?.name || payer?.handle || "the buyer", receiptSlug: receipt?.slug ?? null, purpose: src.purpose,
  };
}

/** Refund states of many sales at once, for lists (money rows, purchases). */
export async function refundStates(sourceIds: string[]): Promise<Map<string, "sending" | "paid">> {
  if (!sourceIds.length) return new Map();
  const rows = await db.select({ source: refunds.sourceRequestId, status: refunds.status, req: refunds.paymentRequestId }).from(refunds).where(inArray(refunds.sourceRequestId, sourceIds));
  return new Map(rows.filter((r) => r.status === "paid" || r.req).map((r) => [r.source, r.status === "paid" ? "paid" as const : "sending" as const]));
}
