import { and, eq } from "drizzle-orm";
import { DELIVERY_NOTE_MAX, nextFulfilment, type FulfilmentStatus } from "@tsunagu/core";
import { blocks, paymentRequests, shopOrders } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/** The creator marks an order sent (with a note); the buyer confirms they received it (the seller does, for a buyer with no account). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such order");
  const [row] = await db.select({ o: shopOrders, creatorId: blocks.userId, paid: paymentRequests.status }).from(shopOrders)
    .innerJoin(blocks, eq(shopOrders.blockId, blocks.id)).innerJoin(paymentRequests, eq(shopOrders.paymentRequestId, paymentRequests.id))
    .where(eq(shopOrders.id, id));
  const actor = row?.creatorId === user.id ? "creator" : row?.o.buyerUserId === user.id ? "buyer" : null;
  if (!row || !actor) return jsonError(404, "No such order");
  if (row.paid !== "paid") return jsonError(409, "This order isn't paid yet");
  const body = (await request.json().catch(() => null)) as { action?: unknown; note?: unknown } | null;
  const action = body?.action === "send" || body?.action === "receive" ? body.action : null;
  if (!action) return jsonError(400, "Unknown action");
  // A buyer who paid with Lightning has no account to confirm with, so the seller marks it received for them.
  const asActor = action === "receive" && actor === "creator" && !row.o.buyerUserId ? "buyer" : actor;
  const next = nextFulfilment(row.o.fulfilmentStatus as FulfilmentStatus, action, asActor);
  if (!next) {
    return jsonError(409, action === "send" ? "Only the seller marks an order sent, once"
      : actor === "buyer" && row.o.fulfilmentStatus === "new" ? "The seller hasn't sent it yet. You can confirm it once it's marked sent."
      : "Only the buyer confirms it arrived, once");
  }
  const note = typeof body?.note === "string" ? body.note.trim() : "";
  if (note.length > DELIVERY_NOTE_MAX) return jsonError(400, `Keep the note under ${DELIVERY_NOTE_MAX + 1} characters`);
  const now = new Date();
  await db.update(shopOrders).set(next === "sent" ? { fulfilmentStatus: next, sentAt: now, sentNote: note || null } : { fulfilmentStatus: next, receivedAt: now })
    .where(and(eq(shopOrders.id, id), eq(shopOrders.fulfilmentStatus, row.o.fulfilmentStatus)));
  return Response.json({ status: next });
}
