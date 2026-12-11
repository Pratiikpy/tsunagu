import { postAccess } from "@/lib/club-posts";
import { readableFile } from "@/lib/club-post-files";
import { decryptToken, jsonError, requireUser } from "@/lib/server";

/** The content key of a club post's file, for whoever may read that post now (ADR-224). */
export async function GET(_request: Request, { params }: { params: Promise<{ blockId: string; assetId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { blockId, assetId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(blockId)) return jsonError(404, "No such file");
  const file = await readableFile(blockId, assetId, await postAccess(blockId, user.id));
  if (!file) return jsonError(403, "This file is for members of the club");
  return Response.json({ key: decryptToken(file.sealedKey), mime: file.mime, fileName: file.fileName }, { headers: { "cache-control": "private, no-store" } });
}
