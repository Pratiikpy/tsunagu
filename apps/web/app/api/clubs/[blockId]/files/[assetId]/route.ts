import { getCiphertext } from "@/lib/media-store";
import { postAccess } from "@/lib/club-posts";
import { readableFile } from "@/lib/club-post-files";
import { jsonError, requireUser } from "@/lib/server";

/** A club post's encrypted file, for whoever may read that post now (ADR-224). It is ciphertext. */
export async function GET(_request: Request, { params }: { params: Promise<{ blockId: string; assetId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { blockId, assetId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(blockId)) return jsonError(404, "No such file");
  const file = await readableFile(blockId, assetId, await postAccess(blockId, user.id));
  if (!file) return jsonError(403, "This file is for members of the club");
  const bytes = await getCiphertext(file.storageKey);
  return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/octet-stream", "cache-control": "private, no-store", "content-length": String(bytes.length) } });
}
