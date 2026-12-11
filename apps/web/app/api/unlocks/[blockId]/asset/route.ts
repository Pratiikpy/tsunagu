import { and, eq, gte, inArray } from "drizzle-orm";
import { UNLOCK_MAX_BYTES, unlockConfigToJson, unlockKindOf } from "@tsunagu/core";
import { blocks, mediaAssets, paymentRequests } from "@tsunagu/db";
import { deleteCiphertext, dropReplacedAsset, headerText, safeMime, storeUpload, UploadRefused } from "@/lib/media-store";
import { db, jsonError, log, requireUser } from "@/lib/server";
import { crossSiteRefusal } from "@/lib/upload-guard";
import { keptLocal, storedBlockVersion } from "@/lib/block-version";
import { unlockBlock } from "@/lib/unlocks";

/** Ciphertext overhead: a 16-byte header and a 16-byte tag per 1 MiB chunk. */
const OVERHEAD = 16 + 16 * (Math.ceil(UNLOCK_MAX_BYTES / (1 << 20)) + 1);

/**
 * Store an unlock's file. The body is already encrypted on the creator's device; the content key
 * arrives only sealed under her own key (x-creator-wrap), which the server cannot open.
 */
export async function POST(request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  // This route skips proxy.ts (its body is streamed, not copied), so it checks the origin itself.
  const crossSite = crossSiteRefusal(request);
  if (crossSite) return crossSite;
  const { user, error } = await requireUser();
  if (!user) return error;
  const block = await unlockBlock((await params).blockId);
  if (!block || block.userId !== user.id) return jsonError(404, "No such block");
  const wrap = request.headers.get("x-creator-wrap") ?? "";
  const name = headerText(request.headers.get("x-file-name"))?.slice(0, 200) ?? null;
  if (name === null) return jsonError(400, "The file's name couldn't be read");
  // Only types that are safe to hand to a fan's browser are kept (audit 06, L8).
  const mime = safeMime(request.headers.get("x-file-type"));
  const plainBytes = Number(request.headers.get("x-plain-bytes"));
  if (!/^[A-Za-z0-9_-]{60,80}$/.test(wrap) || !name || !Number.isInteger(plainBytes) || plainBytes < 0 || plainBytes > UNLOCK_MAX_BYTES) {
    return jsonError(400, "Missing file details");
  }
  // Streamed to disk under a hard cap and the creator's quota, never buffered whole (audit 06, M4).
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
  const kind = unlockKindOf(mime);
  const [asset] = await db.insert(mediaAssets).values({
    userId: user.id, blockId: block.id, kind, storageKey: stored.key, contentKeyId: "v1", bytes: plainBytes, creatorWrap: wrap, mime, fileName: name,
  }).returning({ id: mediaAssets.id }).catch(async (e: unknown) => { await deleteCiphertext(stored.key); throw e; });
  if (!asset) return jsonError(500, "The file couldn't be saved");
  const replaced = block.config.assetId;
  await db.update(blocks).set({ config: { ...unlockConfigToJson({ ...block.config, assetId: asset.id, kind, fileName: name, bytes: plainBytes }), ...(await keptLocal(block.id)) } })
    .where(and(eq(blocks.id, block.id), eq(blocks.userId, user.id)));
  // The file it replaced goes, unless someone bought the block since it was uploaded (they keep it).
  if (replaced && replaced !== asset.id) await dropReplacedAsset(replaced, user.id, (uploadedAt) => soldSince(block.id, uploadedAt)).catch(log.failed("replaced_unlock_drop_failed", { asset: replaced }));
  return Response.json({ assetId: asset.id, version: await storedBlockVersion(user.id, block.id) }, { status: 201 });
}

/** Has anyone paid (or got a payment on its way) for this block since `at`? */
async function soldSince(blockId: string, at: Date): Promise<boolean> {
  const [r] = await db.select({ id: paymentRequests.id }).from(paymentRequests)
    .where(and(eq(paymentRequests.blockId, blockId), inArray(paymentRequests.status, ["paid", "held", "waiting", "open"]), gte(paymentRequests.createdAt, at))).limit(1);
  return Boolean(r);
}
