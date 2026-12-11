import { eq } from "drizzle-orm";
import { isFinal } from "@tsunagu/core";
import { invoices, paymentRequests } from "@tsunagu/db";
import { invoiceForIssuer } from "@/lib/invoices";
import { db, jsonError, log, payments, requireUser } from "@/lib/server";

/**
 * Cancel an unpaid invoice; its link then says so and cannot be paid (audit 05, P1-5). A payment
 * attempt still open is settled with the hub first, outside any lock: given up and its invoice
 * cancelled when nothing of it is on its way. The bill is then voided under its row lock only if no
 * attempt is live, so a payment started meanwhile is never orphaned. A payment that lands on a
 * voided bill anyway is still recorded on it (payments.applyToSubject).
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await invoiceForIssuer(user.id, (await params).id);
  if (!view) return jsonError(404, "No such invoice");
  if (view.state === "paid") return jsonError(409, "It's already paid");
  const [current] = await db.select({ requestId: invoices.paymentRequestId }).from(invoices).where(eq(invoices.id, view.id));
  if (current?.requestId) await payments.abandonUnpaid(current.requestId).catch(log.failed("void_attempt_cancel_failed", { requestId: current.requestId }));
  const outcome = await db.transaction(async (tx) => {
    const [inv] = await tx.select().from(invoices).where(eq(invoices.id, view.id)).for("update");
    if (!inv) return "gone" as const;
    if (inv.status === "paid") return "paid" as const;
    if (inv.status === "void") return "void" as const;
    if (inv.paymentRequestId) {
      const [req] = await tx.select({ status: paymentRequests.status }).from(paymentRequests).where(eq(paymentRequests.id, inv.paymentRequestId));
      if (req && !isFinal(req.status)) return "paying" as const;
    }
    await tx.update(invoices).set({ status: "void" }).where(eq(invoices.id, inv.id));
    return "void" as const;
  });
  if (outcome === "gone") return jsonError(404, "No such invoice");
  if (outcome === "paid") return jsonError(409, "It's already paid");
  if (outcome === "paying") return jsonError(409, "A payment is on its way; wait for it to land or fail");
  return Response.json({ ok: true });
}
