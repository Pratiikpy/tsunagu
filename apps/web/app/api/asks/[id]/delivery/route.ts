import { eq } from "drizzle-orm";
import { UNLOCK_MAX_BYTES } from "@tsunagu/core";
import { asks, mediaAssets } from "@tsunagu/db";
import { askView } from "@/lib/asks";
import { getCiphertext, putCiphertext } from "@/lib/media-store";
import { db, jsonError, requireUser } from "@/lib/server";

/** Ciphertext overhead: a 16-byte header and a 16-byte tag per 1 MiB chunk. */
const OVERHEAD = 16 + 16 * (Math.ceil(UNLOCK_MAX_BYTES / (1 << 20)) + 1);

/**
 * A commission's delivered file. The creator's device encrypts it (core unlock-crypto, "TSU1") and
 * sends only ciphertext plus the key sealed under the creator's own key; the server never sees the
 * file or its key. The key reaches the asker wrapped under their hold secret, once paid (delivery-key).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await askView((await params).id);
  if (!view || view.creatorId !== user.id || view.kind !== "commission") return jsonError(404, "No such commission");
  if (view.answer || (view.state !== "held" && view.state !== "waiting")) return jsonError(409, "This commission isn't waiting for delivery");
  const wrap = request.headers.get("x-creator-wrap") ?? "";
  const name = decodeURIComponent(request.headers.get("x-file-name") ?? "").slice(0, 200);
  const mime = (request.headers.get("x-file-type") ?? "application/octet-stream").slice(0, 100);
  const plainBytes = Number(request.headers.get("x-plain-bytes"));
  if (!/^[A-Za-z0-9_-]{60,80}$/.test(wrap) || !name || !Number.isInteger(plainBytes) || plainBytes < 1 || plainBytes > UNLOCK_MAX_BYTES) {
    return jsonError(400, "Missing file details (files up to 100 MB)");
  }
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length > plainBytes + OVERHEAD || body.length < 32 || String.fromCharCode(...body.subarray(0, 4)) !== "TSU1") {
    return jsonError(400, "That file wasn't encrypted by Tsunagu");
  }
  const storageKey = await putCiphertext(body);
  const [asset] = await db.insert(mediaAssets).values({
    userId: user.id, kind: "commission", storageKey, contentKeyId: `ask:${view.id}`, bytes: plainBytes, creatorWrap: wrap, mime, fileName: name,
  }).returning({ id: mediaAssets.id });
  if (!asset) return jsonError(500, "The file couldn't be saved");
  await db.update(asks).set({ deliveryAssetId: asset.id, deliveryWrap: null }).where(eq(asks.id, view.id));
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
