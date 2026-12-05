import { and, eq } from "drizzle-orm";
import { invoices } from "@tsunagu/db";
import { invoiceForIssuer } from "@/lib/invoices";
import { db, jsonError, requireUser } from "@/lib/server";

/** Cancel an unpaid invoice; its link then says so and cannot be paid. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await invoiceForIssuer(user.id, (await params).id);
  if (!view) return jsonError(404, "No such invoice");
  if (view.state === "paid") return jsonError(409, "It's already paid");
  if (view.state === "paying") return jsonError(409, "A payment is on its way; wait for it to land or fail");
  await db.update(invoices).set({ status: "void" }).where(and(eq(invoices.id, view.id), eq(invoices.status, "open")));
  return Response.json({ ok: true });
}
