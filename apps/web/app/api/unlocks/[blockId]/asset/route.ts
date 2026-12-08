import { and, eq } from "drizzle-orm";
import { UNLOCK_MAX_BYTES, unlockConfigToJson, unlockKindOf } from "@tsunagu/core";
import { blocks, mediaAssets } from "@tsunagu/db";
import { putCiphertext } from "@/lib/media-store";
import { db, jsonError, requireUser } from "@/lib/server";
import { keptLocal, storedBlockVersion } from "@/lib/block-version";
import { unlockBlock } from "@/lib/unlocks";

/** Ciphertext overhead: a 16-byte header and a 16-byte tag per 1 MiB chunk. */
const OVERHEAD = 16 + 16 * (Math.ceil(UNLOCK_MAX_BYTES / (1 << 20)) + 1);

/**
 * Store an unlock's file. The body is already encrypted on the creator's device; the content key
 * arrives only sealed under her own key (x-creator-wrap), which the server cannot open.
 */
export async function POST(request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const block = await unlockBlock((await params).blockId);
  if (!block || block.userId !== user.id) return jsonError(404, "No such block");
  const wrap = request.headers.get("x-creator-wrap") ?? "";
  const name = decodeURIComponent(request.headers.get("x-file-name") ?? "").slice(0, 200);
  const mime = (request.headers.get("x-file-type") ?? "application/octet-stream").slice(0, 100);
  const plainBytes = Number(request.headers.get("x-plain-bytes"));
  if (!/^[A-Za-z0-9_-]{60,80}$/.test(wrap) || !name || !Number.isInteger(plainBytes) || plainBytes < 0 || plainBytes > UNLOCK_MAX_BYTES) {
    return jsonError(400, "Missing file details");
  }
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length > plainBytes + OVERHEAD || body.length < 32 || String.fromCharCode(...body.subarray(0, 4)) !== "TSU1") {
    return jsonError(400, "That file wasn't encrypted by Tsunagu");
  }
  const storageKey = await putCiphertext(body);
  const kind = unlockKindOf(mime);
  const [asset] = await db.insert(mediaAssets).values({
    userId: user.id, blockId: block.id, kind, storageKey, contentKeyId: "v1", bytes: plainBytes, creatorWrap: wrap, mime, fileName: name,
  }).returning({ id: mediaAssets.id });
  if (!asset) return jsonError(500, "The file couldn't be saved");
  await db.update(blocks).set({ config: { ...unlockConfigToJson({ ...block.config, assetId: asset.id, kind, fileName: name, bytes: plainBytes }), ...(await keptLocal(block.id)) } })
    .where(and(eq(blocks.id, block.id), eq(blocks.userId, user.id)));
  return Response.json({ assetId: asset.id, version: await storedBlockVersion(user.id, block.id) }, { status: 201 });
}
