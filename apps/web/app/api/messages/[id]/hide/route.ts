import { and, eq } from "drizzle-orm";
import { messages, paymentRequests } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * The creator takes a note off her wall (ADR-195): it stays hers to read in Money, and leaves the
 * wall, the stream overlay, the receipt and supporter levels. POST hides; DELETE shows it again.
 * Only a note its fan made public can be shown: hiding is the creator's own mark (`hidden_at`), and
 * the fan's choice (`public`) is never changed here, so a private note can't be published (N4).
 */
async function setShown(request: Request, id: string, shown: boolean) {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such note");
  const [row] = await db.select({ id: messages.id, public: messages.public }).from(messages).innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .where(and(eq(messages.id, id), eq(paymentRequests.payeeUserId, user.id)));
  if (!row) return jsonError(404, "No such note");
  if (shown && !row.public) return jsonError(409, "This note was sent privately, so it stays off the wall");
  await db.update(messages).set({ hiddenAt: shown ? null : new Date() }).where(eq(messages.id, row.id));
  return Response.json({ public: shown });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return setShown(request, (await params).id, false);
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return setShown(request, (await params).id, true);
}
