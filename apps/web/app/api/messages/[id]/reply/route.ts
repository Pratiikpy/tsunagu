import { and, eq } from "drizzle-orm";
import { validateMessage } from "@tsunagu/core";
import { messages, paymentRequests } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/** A note the signed-in creator was paid with, and may answer: public, on a paid payment to them. */
async function ownNote(id: string, userId: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db.select({ id: messages.id }).from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .where(and(eq(messages.id, id), eq(paymentRequests.payeeUserId, userId), eq(paymentRequests.status, "paid"), eq(messages.public, true)));
  return row ?? null;
}

/** The creator replies to a supporter's note; the reply shows under it on the wall and the receipt. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const note = await ownNote((await params).id, user.id);
  if (!note) return jsonError(404, "No such note on your wall");
  const body = (await request.json().catch(() => null)) as { reply?: unknown } | null;
  const reply = typeof body?.reply === "string" ? body.reply.trim() : "";
  if (!reply) return jsonError(400, "Write a reply first");
  if (!validateMessage(reply).ok) return jsonError(400, "Replies are at most 280 characters");
  await db.update(messages).set({ reply, repliedAt: new Date() }).where(eq(messages.id, note.id));
  return Response.json({ reply });
}

/** Take a reply back. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const note = await ownNote((await params).id, user.id);
  if (!note) return jsonError(404, "No such note on your wall");
  await db.update(messages).set({ reply: null, repliedAt: null }).where(eq(messages.id, note.id));
  return Response.json({ reply: null });
}
