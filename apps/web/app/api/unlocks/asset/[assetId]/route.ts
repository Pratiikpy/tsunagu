import { eq } from "drizzle-orm";
import { mediaAssets } from "@tsunagu/db";
import { getCiphertext } from "@/lib/media-store";
import { db, jsonError, requireUser } from "@/lib/server";
import { meteredBlock, paidChapters, provenChapter } from "@/lib/metered";
import { lightningUnlock, paidUnlock, provenUnlock } from "@/lib/unlocks";
import { grantAllows } from "@/lib/keepsakes";

/**
 * The encrypted file, for its creator, someone who paid for it, or anyone when it is a story's free
 * first chapter. It is ciphertext either way. A buyer right after paying may prove it with the
 * payment's secret (x-payment-secret), before the hub's record has been read. Someone who paid with
 * Lightning, with no account, proves it the same way: their paid payment's secret (PLAN 10.1).
 * Whoever holds the purchase's keepsake on chain gets a short-lived grant for it (PLAN 10.4).
 */
export async function GET(request: Request, { params }: { params: Promise<{ assetId: string }> }) {
  const { user } = await requireUser();
  const id = (await params).assetId;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such file");
  const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id));
  if (!asset?.blockId) return jsonError(404, "No such file");
  const story = asset.chapterIndex !== null ? await meteredBlock(asset.blockId) : null;
  const freeChapter = Boolean(story?.config.firstFree && story.config.chapters[0]?.assetId === asset.id);
  const allowed = freeChapter || (user && (asset.userId === user.id
    || (story ? ((await paidChapters(user.id, [asset.id])).paid.has(asset.id) || Boolean(await provenChapter(user.id, asset.id, request.headers.get("x-payment-secret")))) : Boolean(await paidUnlock(user.id, asset.blockId) ?? await provenUnlock(user.id, asset.blockId, request.headers.get("x-payment-secret"))))));
  const byLightning = !allowed && !story && Boolean(await lightningUnlock(asset.blockId, request.headers.get("x-payment-secret")));
  const byKeepsake = !allowed && !byLightning && !story && await grantAllows(request.headers.get("x-keepsake-grant"), asset.id);
  if (!allowed && !byLightning && !byKeepsake) return jsonError(user ? 403 : 401, "Unlock this first");
  const bytes = await getCiphertext(asset.storageKey);
  return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/octet-stream", "cache-control": "private, no-store", "content-length": String(bytes.length) } });
}
