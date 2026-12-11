import { and, eq } from "drizzle-orm";
import { UNLOCK_MAX_BYTES, unlockKindOf } from "@tsunagu/core";
import { blocks, clubPostKeys, mediaAssets } from "@tsunagu/db";
import { deleteCiphertext, headerText, safeMime, storeUpload, UploadRefused } from "@/lib/media-store";
import { db, encryptToken, jsonError, requireUser } from "@/lib/server";
import { crossSiteRefusal } from "@/lib/upload-guard";

/** Ciphertext overhead: a 16-byte header and a 16-byte tag per 1 MiB chunk (as for unlocks). */
const OVERHEAD = 16 + 16 * (Math.ceil(UNLOCK_MAX_BYTES / (1 << 20)) + 1);

/**
 * Store a file for a club post (ADR-224). The body is encrypted on the creator's device with the
 * unlock format; its content key comes with it (x-member-key) and is kept sealed with the server's
 * token key, so members' browsers can be given it while they may read the club's posts.
 */
export async function POST(request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  // This route skips proxy.ts (its body is streamed, not copied), so it checks the origin itself.
  const crossSite = crossSiteRefusal(request);
  if (crossSite) return crossSite;
  const { user, error } = await requireUser();
  if (!user) return error;
  const blockId = (await params).blockId;
  if (!/^[0-9a-f-]{36}$/.test(blockId)) return jsonError(404, "No such club");
  const [club] = await db.select({ owner: blocks.userId }).from(blocks).where(and(eq(blocks.id, blockId), eq(blocks.type, "membership")));
  if (!club || club.owner !== user.id) return jsonError(404, "No such club");
  const key = request.headers.get("x-member-key") ?? "";
  const name = headerText(request.headers.get("x-file-name"))?.slice(0, 200) ?? null;
  const mime = safeMime(request.headers.get("x-file-type"));
  const plainBytes = Number(request.headers.get("x-plain-bytes"));
  if (!/^[A-Za-z0-9_-]{43}$/.test(key) || !name || !Number.isInteger(plainBytes) || plainBytes < 1 || plainBytes > UNLOCK_MAX_BYTES) return jsonError(400, "Missing file details");
  let stored;
  try {
    stored = await storeUpload(request, { userId: user.id, maxBytes: plainBytes + OVERHEAD, plainBytes });
  } catch (e) {
    if (e instanceof UploadRefused) return jsonError(e.status, e.message);
    throw e;
  }
  if (stored.length < 32 || stored.head !== "TSU1") {
    await deleteCiphertext(stored.key);
    return jsonError(400, "That file wasn't encrypted by Tsunagu");
  }
  const assetId = await db.transaction(async (tx) => {
    const [asset] = await tx.insert(mediaAssets).values({
      userId: user.id, blockId, kind: unlockKindOf(mime), storageKey: stored.key, contentKeyId: "club-v1", bytes: plainBytes, creatorWrap: null, mime, fileName: name,
    }).returning({ id: mediaAssets.id });
    if (!asset) throw new Error("media asset insert returned nothing");
    await tx.insert(clubPostKeys).values({ mediaAssetId: asset.id, blockId, sealedKey: encryptToken(key) });
    return asset.id;
  }).catch(async (e: unknown) => { await deleteCiphertext(stored.key); throw e; });
  return Response.json({ assetId }, { status: 201 });
}
