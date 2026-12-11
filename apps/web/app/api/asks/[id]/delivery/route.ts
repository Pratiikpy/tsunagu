import { eq } from "drizzle-orm";
import { UNLOCK_MAX_BYTES } from "@tsunagu/core";
import { asks, mediaAssets } from "@tsunagu/db";
import { askView } from "@/lib/asks";
import { deleteCiphertext, dropReplacedAsset, getCiphertext, headerText, safeMime, storeUpload, UploadRefused } from "@/lib/media-store";
import { db, jsonError, log, requireUser } from "@/lib/server";
import { crossSiteRefusal } from "@/lib/upload-guard";

/** Ciphertext overhead: a 16-byte header and a 16-byte tag per 1 MiB chunk. */
const OVERHEAD = 16 + 16 * (Math.ceil(UNLOCK_MAX_BYTES / (1 << 20)) + 1);

/**
 * A commission's delivered file. The creator's device encrypts it (core unlock-crypto, "TSU1") and
 * sends only ciphertext plus the key sealed under the creator's own key; the server never sees the
 * file or its key. The key reaches the asker wrapped under their hold secret, once paid (delivery-key).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // This route skips proxy.ts (its body is streamed, not copied), so it checks the origin itself.
  const crossSite = crossSiteRefusal(request);
  if (crossSite) return crossSite;
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await askView((await params).id);
  if (!view || view.creatorId !== user.id || view.kind !== "commission") return jsonError(404, "No such commission");
  if (view.answer || (view.state !== "held" && view.state !== "waiting")) return jsonError(409, "This commission isn't waiting for delivery");
  const wrap = request.headers.get("x-creator-wrap") ?? "";
  const name = headerText(request.headers.get("x-file-name"))?.slice(0, 200) ?? null;
  if (name === null) return jsonError(400, "The file's name couldn't be read");
  // Only types that are safe to hand to a fan's browser are kept (audit 06, L8).
  const mime = safeMime(request.headers.get("x-file-type"));
  const plainBytes = Number(request.headers.get("x-plain-bytes"));
  if (!/^[A-Za-z0-9_-]{60,80}$/.test(wrap) || !name || !Number.isInteger(plainBytes) || plainBytes < 1 || plainBytes > UNLOCK_MAX_BYTES) {
    return jsonError(400, "Missing file details (files up to 100 MB)");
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
  const storageKey = stored.key;
  const [asset] = await db.insert(mediaAssets).values({
    userId: user.id, kind: "commission", storageKey, contentKeyId: `ask:${view.id}`, bytes: plainBytes, creatorWrap: wrap, mime, fileName: name,
  }).returning({ id: mediaAssets.id }).catch(async (e: unknown) => { await deleteCiphertext(storageKey); throw e; });
  if (!asset) return jsonError(500, "The file couldn't be saved");
  const [before] = await db.select({ replaced: asks.deliveryAssetId }).from(asks).where(eq(asks.id, view.id));
  await db.update(asks).set({ deliveryAssetId: asset.id, deliveryWrap: null }).where(eq(asks.id, view.id));
  // A delivery replaced before it was sent is never seen by the asker: its file goes.
  if (before?.replaced && before.replaced !== asset.id) await dropReplacedAsset(before.replaced, user.id, async () => false).catch(log.failed("replaced_delivery_drop_failed", { asset: before.replaced }));
  return Response.json({ assetId: asset.id }, { status: 201 });
}

/** The encrypted file: the creator any time; the asker only once the commission is paid. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await askView((await params).id);
  if (!view?.delivery || (user.id !== view.creatorId && user.id !== view.askerId)) return jsonError(404, "No delivery here");
  if (user.id === view.askerId && view.state !== "answered") return jsonError(403, "The piece opens once it's paid");
  const [asset] = await db.select({ storageKey: mediaAssets.storageKey }).from(mediaAssets).where(eq(mediaAssets.id, view.delivery.assetId));
  if (!asset) return jsonError(404, "No delivery here");
  const bytes = await getCiphertext(asset.storageKey);
  return new Response(Buffer.from(bytes), { headers: { "content-type": "application/octet-stream", "cache-control": "private, no-store" } });
}
