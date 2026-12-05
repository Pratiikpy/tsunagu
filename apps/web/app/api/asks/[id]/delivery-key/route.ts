import { and, eq, isNull } from "drizzle-orm";
import { asks } from "@tsunagu/db";
import { askView } from "@/lib/asks";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * The commission's file key, wrapped by the creator's pocket under the asker's hold secret just
 * before it collects the payment. Useless until the asker's own payment succeeds (that is when
 * their pocket learns the secret), and shown to them only once paid. Set once.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await askView((await params).id);
  if (!view || view.creatorId !== user.id || view.kind !== "commission" || !view.delivery) return jsonError(404, "No such commission");
  const body = (await request.json().catch(() => null)) as { wrap?: unknown } | null;
  if (typeof body?.wrap !== "string" || !/^[A-Za-z0-9_-]{60,80}$/.test(body.wrap)) return jsonError(400, "Missing key");
  if (view.deliveryWrap) return Response.json({ ok: true, alreadySet: view.deliveryWrap === body.wrap });
  await db.update(asks).set({ deliveryWrap: body.wrap }).where(and(eq(asks.id, view.id), isNull(asks.deliveryWrap)));
  return Response.json({ ok: true });
}
