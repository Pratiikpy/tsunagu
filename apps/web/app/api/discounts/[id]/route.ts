import { and, eq } from "drizzle-orm";
import { discountCodes } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

type Params = { params: Promise<{ id: string }> };

/** Pause or resume one of her codes. Orders already paid with it keep their discount. */
export async function PATCH(request: Request, { params }: Params) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such code");
  const body = (await request.json().catch(() => null)) as { active?: unknown } | null;
  if (typeof body?.active !== "boolean") return jsonError(400, "Say whether the code works");
  const [row] = await db.update(discountCodes).set({ active: body.active }).where(and(eq(discountCodes.id, id), eq(discountCodes.userId, user.id))).returning({ id: discountCodes.id });
  if (!row) return jsonError(404, "No such code");
  return Response.json({ ok: true });
}

/** Remove a code. Orders that used it keep its name and the amount it took off (shop_order_details). */
export async function DELETE(_request: Request, { params }: Params) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such code");
  const [row] = await db.delete(discountCodes).where(and(eq(discountCodes.id, id), eq(discountCodes.userId, user.id))).returning({ id: discountCodes.id });
  if (!row) return jsonError(404, "No such code");
  return Response.json({ ok: true });
}
