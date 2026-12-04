import { eq } from "drizzle-orm";
import { paymentRequests, receipts } from "@tsunagu/db";
import { reconcile } from "@/lib/payments";
import { db, jsonError, requireUser } from "@/lib/server";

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
  return Response.json({ status, receipt: receipt?.slug ?? null });
}
