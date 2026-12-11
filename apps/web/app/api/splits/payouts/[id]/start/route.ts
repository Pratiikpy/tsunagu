import { eq } from "drizzle-orm";
import { paymentRequests, splitPayouts, users } from "@tsunagu/db";
import { assetOf, isFinal } from "@tsunagu/core";
import { subjectOf } from "@tsunagu/payments";
import { chargeContext, chargeErrorResponse, createInstantCharge, ensureInvoice, receivingPocket, retireLapsedAttempt, retryOnRetiredSlot, sleepIfAway } from "@/lib/charge";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * Start sending one share (LLD §6.6): a payment request issued for the collaborator, paid from the
 * owner's pocket. Every payment crosses the hub, which takes its 1% routing fee, so the owner sends
 * exactly the share and the collaborator receives it less that fee (ADR-21). A share in flight is
 * returned as is.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such share");
  const [row] = await db.select({ p: splitPayouts, owner: paymentRequests.payeeUserId, asset: paymentRequests.assetId }).from(splitPayouts)
    .innerJoin(paymentRequests, eq(splitPayouts.sourceRequestId, paymentRequests.id)).where(eq(splitPayouts.id, id));
  if (!row || row.owner !== user.id) return jsonError(404, "No such share");
  if (row.p.status !== "pending") return jsonError(409, "This share is already sent");
  const recipientPocket = await receivingPocket(row.p.recipientUserId);
  const [recipient] = await db.select({ handle: users.handle }).from(users).where(eq(users.id, row.p.recipientUserId));
  if (!recipientPocket?.tokenCiphertext) return jsonError(409, `${recipient?.handle ?? "They"} hasn't set up a pocket yet; the share waits for them`);
  // A share is paid in what the sale was paid in.
  const asset = assetOf(row.asset);
  try {
    const out = await retryOnRetiredSlot(async () => {
      // An earlier attempt past its time is settled with the hub first, outside the lock (audit 05, P1-3).
      await retireLapsedAttempt((await db.select({ r: splitPayouts.paymentRequestId }).from(splitPayouts).where(eq(splitPayouts.id, id)))[0]?.r);
      const context = await chargeContext(recipientPocket, asset);
      const recorded = await db.transaction(async (tx) => {
        const [locked] = await tx.select().from(splitPayouts).where(eq(splitPayouts.id, id)).for("update");
        if (!locked || locked.status !== "pending") return { refuse: "This share is already sent" } as const;
        if (locked.paymentRequestId) {
          const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, locked.paymentRequestId));
          // Already paid and on its way (waiting for the collaborator, or held): never charge again.
          // An unpaid one is reused while it can still be paid, and is never replaced on the clock alone.
          if (prev && !isFinal(prev.status)) {
            if (prev.status !== "open" || prev.expiresAt > new Date()) return { req: prev };
            return { refuse: "The last payment of this share is still on its way. Wait for it to land or come back." } as const;
          }
        }
        const req = await createInstantCharge(tx, {
          payeeUserId: row.p.recipientUserId, payeePocket: recipientPocket, payerUserId: user.id, blockId: null, purpose: "split_payout", price: locked.assetAmount,
          idempotencyKey: `split:${id}:${crypto.randomUUID()}`, asset, subject: subjectOf("split_payout", id), context,
        });
        if (!req) return { refuse: `${recipient?.handle ?? "They"} needs to open Tsunagu before their share can be sent` } as const;
        await tx.update(splitPayouts).set({ paymentRequestId: req.id, paymentHash: req.paymentHash, attempts: locked.attempts + 1 }).where(eq(splitPayouts.id, id));
        return { req };
      });
      if ("refuse" in recorded) return recorded;
      return { req: await ensureInvoice(recorded.req, "Split share") };
    });
    if ("refuse" in out) return jsonError(409, out.refuse ?? "This share can't be sent now");
    await sleepIfAway(recipientPocket);
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: (out.req.assetAmount + out.req.platformFee).toString(), payAsset: out.req.assetId });
  } catch (e) {
    const answer = chargeErrorResponse(e, "split_hub_error");
    if (answer) return answer;
    throw e;
  }
}
