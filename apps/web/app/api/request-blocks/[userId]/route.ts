import { and, eq } from "drizzle-orm";
import { requestBlocks } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/** The creator lets someone she blocked send her requests again (ADR-226). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const blocked = (await params).userId;
  if (!/^[0-9a-f-]{36}$/.test(blocked)) return jsonError(404, "Not blocked");
  const gone = await db.delete(requestBlocks).where(and(eq(requestBlocks.creatorUserId, user.id), eq(requestBlocks.blockedUserId, blocked))).returning({ id: requestBlocks.blockedUserId });
  if (!gone.length) return jsonError(404, "Not blocked");
  return Response.json({ unblocked: true });
}
