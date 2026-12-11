import { and, eq, sql } from "drizzle-orm";
import { assetOf, isFinal, refundQuote, refundReason, refundRefusal } from "@tsunagu/core";
import { lightningOrders, paymentRequests, refunds, users } from "@tsunagu/db";
import { chargeContext, chargeErrorResponse, createInstantCharge, ensureInvoice, receivingPocket, retireLapsedAttempt, retryOnRetiredSlot, sleepIfAway } from "@/lib/charge";
import { refundView } from "@/lib/refunds";
import { db, jsonError, pocketSettings, requireUser } from "@/lib/server";

/** A refusal decided under the sale's lock: nothing was charged. */
class Refused extends Error {
  constructor(message: string, public readonly status = 409) { super(message); }
}

/** The refund of one sale, for its creator or its payer: `?source=<payment request id>`. */
export async function GET(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const source = new URL(request.url).searchParams.get("source") ?? "";
  const view = await refundView(source, user.id);
  if (!view) return jsonError(404, "No such payment");
  return Response.json(view);
}

/**
 * Start the creator's full refund of one of her sales (ADR-190): a payment from her pocket to the
 * payer's for everything they paid, the return hop's 1% on her. The caller's pocket pays the
 * returned invoice. The charge is recorded under one lock per sale, so two taps can't send it
 * twice, and its hub invoice is made after (two-phase charges); a refund on its way is answered
 * as it is. Room in the payer's pocket is checked by the charge itself.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { source?: unknown; reason?: unknown } | null;
  const source = typeof body?.source === "string" && /^[0-9a-f-]{36}$/.test(body.source) ? body.source : null;
  if (!source) return jsonError(400, "Say which payment to refund");
  const note = refundReason(body?.reason);
  if ("error" in note) return jsonError(400, note.error);
  const [pre] = await db.select({ payer: paymentRequests.payerUserId, asset: paymentRequests.assetId, payee: paymentRequests.payeeUserId }).from(paymentRequests).where(eq(paymentRequests.id, source));
  if (!pre || pre.payee !== user.id) return jsonError(404, "No such payment");
  const payerPocket = pre.payer ? await receivingPocket(pre.payer) : null;
  const asset = assetOf(pre.asset);
  try {
    const out = await retryOnRetiredSlot(async () => {
      // An earlier attempt past its time is settled with the hub first, outside the lock.
      const [prior] = await db.select({ r: refunds.paymentRequestId }).from(refunds).where(eq(refunds.sourceRequestId, source));
      await retireLapsedAttempt(prior?.r ?? null);
      const context = payerPocket?.tokenCiphertext ? await chargeContext(payerPocket, asset) : null;
      const recorded = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`refund:${source}`}))`);
        const [src] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, source));
        if (!src || src.payeeUserId !== user.id) throw new Refused("No such payment", 404);
        const [existing] = await tx.select().from(refunds).where(eq(refunds.sourceRequestId, src.id));
        if (existing?.paymentRequestId) {
          const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, existing.paymentRequestId));
          // Unpaid and still payable: hand the same one back (a retry after a closed tab).
          if (prev && prev.status === "open" && prev.expiresAt > new Date()) return { req: prev };
          if (prev && !isFinal(prev.status)) throw new Refused("This refund is already on its way");
          if (existing.status === "paid") throw new Refused("This payment is already refunded");
        }
        const [ln] = await tx.select({ id: lightningOrders.paymentRequestId }).from(lightningOrders).where(eq(lightningOrders.paymentRequestId, src.id));
        const refusal = refundRefusal({ purpose: src.purpose, status: src.status, payerUserId: src.payerUserId, payerHasPocket: Boolean(payerPocket?.tokenCiphertext),
          paidAt: src.heldAt ?? src.updatedAt, alreadyRefunding: existing?.status === "paid", lightning: Boolean(ln) });
        if (refusal || !src.payerUserId || !payerPocket || !context) throw new Refused(refusal ?? "This payment can't be refunded");
        const quote = refundQuote(src.assetAmount, src.platformFee, pocketSettings.platformFeeBasisPoints);
        const [payer] = await tx.select({ handle: users.handle }).from(users).where(eq(users.id, src.payerUserId));
        const req = await createInstantCharge(tx, {
          payeeUserId: src.payerUserId, payeePocket: payerPocket, payerUserId: user.id, blockId: src.blockId, purpose: "refund", price: quote.fromCreator,
          idempotencyKey: `refund:${src.id}:${crypto.randomUUID()}`, asset, context,
        });
        if (!req) throw new Refused(`${payer?.handle ?? "The buyer"} needs to open Tsunagu once before the refund can reach them. Nothing was sent; try again later`);
        if (existing) {
          await tx.update(refunds).set({ paymentRequestId: req.id, paymentHash: req.paymentHash, reason: note.reason ?? existing.reason })
            .where(and(eq(refunds.id, existing.id), eq(refunds.status, "sending")));
        } else {
          await tx.insert(refunds).values({ sourceRequestId: src.id, creatorUserId: user.id, payerUserId: src.payerUserId, assetAmount: quote.toPayer,
            assetId: src.assetId, reason: note.reason, paymentRequestId: req.id, paymentHash: req.paymentHash });
        }
        return { req };
      });
      return { req: await ensureInvoice(recorded.req, "Refund") };
    });
    if (payerPocket) await sleepIfAway(payerPocket);
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: (out.req.assetAmount + out.req.platformFee).toString(), payAsset: out.req.assetId });
  } catch (e) {
    if (e instanceof Refused) return jsonError(e.status, e.message);
    // The buyer's pocket can't take it now, the payer has too many open, or the hub refused: said in words, nothing sent.
    const answer = chargeErrorResponse(e, "refund_hub_error");
    if (answer) return answer;
    throw e;
  }
}

export const dynamic = "force-dynamic";
