import { and, eq } from "drizzle-orm";
import { clubPosts, mediaAssets } from "@tsunagu/db";
import { deleteCiphertext } from "@/lib/media-store";
import { db, jsonError, requireUser } from "@/lib/server";

/** The creator removes one of her posts, and the file attached to it (ADR-224). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ blockId: string; postId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { blockId, postId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(blockId) || !/^[0-9a-f-]{36}$/.test(postId)) return jsonError(404, "No such post");
  const gone = await db.delete(clubPosts).where(and(eq(clubPosts.id, postId), eq(clubPosts.blockId, blockId), eq(clubPosts.authorUserId, user.id))).returning({ id: clubPosts.id, file: clubPosts.mediaAssetId });
  if (!gone.length) return jsonError(404, "No such post");
  const fileId = gone[0]?.file;
  if (fileId) {
    const [asset] = await db.delete(mediaAssets).where(and(eq(mediaAssets.id, fileId), eq(mediaAssets.userId, user.id))).returning({ storageKey: mediaAssets.storageKey });
    if (asset) await deleteCiphertext(asset.storageKey).catch(() => undefined);
  }
  return Response.json({ removed: true });
}
