import { and, eq } from "drizzle-orm";
import { clubPosts } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/** The creator removes one of her posts. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ blockId: string; postId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { blockId, postId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(blockId) || !/^[0-9a-f-]{36}$/.test(postId)) return jsonError(404, "No such post");
  const gone = await db.delete(clubPosts).where(and(eq(clubPosts.id, postId), eq(clubPosts.blockId, blockId), eq(clubPosts.authorUserId, user.id))).returning({ id: clubPosts.id });
  if (!gone.length) return jsonError(404, "No such post");
  return Response.json({ removed: true });
}
