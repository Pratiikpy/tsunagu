import { eq } from "drizzle-orm";
import { paymentRequests, receipts } from "@tsunagu/db";
import { reconcile } from "@/lib/payments";
import { db, gateway, jsonError, requireUser } from "@/lib/server";

/** Status read through from the hub (payer or payee only). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such payment");
  const [req] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, id));
  if (!req || (req.payerUserId !== user.id && req.payeeUserId !== user.id)) return jsonError(404, "No such payment");
  const status = await reconcile(id);
  const [receipt] = status === "paid" ? await db.select({ slug: receipts.publicSlug }).from(receipts).where(eq(receipts.paymentRequestId, id)) : [];
  // While the payee is away the hub holds the payment until its buffer deadline, then returns it.
  let returnsAt: string | null = null;
  if (status === "waiting") {
    const d = (await gateway.paymentDelivery(req.paymentHash).catch(() => null)) as { status?: string; buffer_deadline?: string | number } | null;
    if (d?.status === "in_flight") {
      // Handed to her runtime after her pocket went: it goes back only when the payer's own payment
      // expires, which the reconciler just read from the payer's pocket (QA area C, finding 1).
      const [now] = await db.select({ at: paymentRequests.lockExpiresAt }).from(paymentRequests).where(eq(paymentRequests.id, id));
      returnsAt = now?.at ? now.at.toISOString() : null;
    } else {
      const ms = d?.buffer_deadline === undefined ? NaN : Number(BigInt(d.buffer_deadline));
      if (Number.isFinite(ms) && ms > 0) returnsAt = new Date(ms).toISOString();
    }
  }
  return Response.json({ status, receipt: receipt?.slug ?? null, returnsAt });
}
