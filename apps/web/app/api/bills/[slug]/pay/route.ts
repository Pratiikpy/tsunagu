import { eq } from "drizzle-orm";
import { isFinal } from "@tsunagu/core";
import { invoices, paymentRequests } from "@tsunagu/db";
import { subjectOf } from "@tsunagu/payments";
import { invoiceBySlug } from "@/lib/invoices";
import { chargeContext, chargeErrorResponse, createInstantCharge, ensureInvoice, receivingPocket, retireLapsedAttempt, retryOnRetiredSlot, sleepIfAway } from "@/lib/charge";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * Pay an invoice from its link (F_InvoicePay). The invoice row is locked: one payment at a time,
 * and a paid or cancelled invoice cannot be paid again. Each attempt names the bill as its subject,
 * so whichever attempt lands is recorded on the bill (audit 05, P1-3). A new attempt replaces an
 * earlier one only once the hub shows the earlier one can never land: never on the server's clock.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await invoiceBySlug((await params).slug);
  if (!view) return jsonError(404, "No such bill");
  if (view.issuerId === user.id) return jsonError(400, "You can't pay your own invoice");
  if (view.state === "paid") return jsonError(409, "This bill is already paid");
  if (view.state === "void") return jsonError(409, `${view.issuerName} cancelled this bill`);
  const issuerPocket = await receivingPocket(view.issuerId);
  if (!issuerPocket?.tokenCiphertext) return jsonError(409, `${view.issuerName} hasn't set up their pocket yet`);
  const total = BigInt(view.total);
  const description = `${view.number} ${view.title}`;
  try {
    const out = await retryOnRetiredSlot(async () => {
      // An earlier attempt past its time is settled with the hub first (outside the lock): it is
      // given up and its invoice cancelled only when nothing of it is on its way.
      const [current] = await db.select({ requestId: invoices.paymentRequestId }).from(invoices).where(eq(invoices.id, view.id));
      await retireLapsedAttempt(current?.requestId);
      const context = await chargeContext(issuerPocket, view.assetId);
      const recorded = await db.transaction(async (tx) => {
        const [inv] = await tx.select().from(invoices).where(eq(invoices.id, view.id)).for("update");
        if (!inv || inv.status !== "open") return { refuse: "This bill can't be paid now" } as const;
        if (inv.paymentRequestId) {
          const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, inv.paymentRequestId));
          if (prev && !isFinal(prev.status)) {
            if (prev.payerUserId !== user.id) return { refuse: "Someone is paying this bill right now" } as const;
            if (prev.status !== "open" || prev.expiresAt > new Date()) return { req: prev };
            return { refuse: "Your last payment for this bill is still on its way. Wait for it to land or come back." } as const;
          }
        }
        const req = await createInstantCharge(tx, {
          payeeUserId: view.issuerId, payeePocket: issuerPocket, payerUserId: user.id, blockId: null, purpose: "invoice", price: total,
          idempotencyKey: `invoice:${view.id}:${crypto.randomUUID()}`, asset: view.assetId, subject: subjectOf("invoice", view.id), context,
        });
        if (!req) return null;
        await tx.update(invoices).set({ paymentRequestId: req.id }).where(eq(invoices.id, view.id));
        return { req };
      });
      if (recorded === null || "refuse" in recorded) return recorded;
      return { req: await ensureInvoice(recorded.req, description) };
    });
    if (out === null) return jsonError(409, `${view.issuerName} needs to open Tsunagu before this bill can be paid`);
    if ("refuse" in out) return jsonError(409, out.refuse ?? "This bill can't be paid now");
    await sleepIfAway(issuerPocket);
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: (out.req.assetAmount + out.req.platformFee).toString(), payAsset: out.req.assetId });
  } catch (e) {
    const answer = chargeErrorResponse(e, "bill_hub_error");
    if (answer) return answer;
    throw e;
  }
}
