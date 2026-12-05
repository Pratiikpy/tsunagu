import { eq } from "drizzle-orm";
import { mediaAssets } from "@tsunagu/db";
import { getCiphertext } from "@/lib/media-store";
import { db, jsonError, requireUser } from "@/lib/server";
import { meteredBlock, paidChapters } from "@/lib/metered";
import { paidUnlock } from "@/lib/unlocks";

/**
 * The encrypted file, for its creator, someone who paid for it, or anyone when it is a story's free
 * first chapter. It is ciphertext either way.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ assetId: string }> }) {
  const { user } = await requireUser();
  const id = (await params).assetId;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such file");
  const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id));
  if (!asset?.blockId) return jsonError(404, "No such file");
  const story = asset.chapterIndex !== null ? await meteredBlock(asset.blockId) : null;
  const freeChapter = Boolean(story?.config.firstFree && story.config.chapters[0]?.assetId === asset.id);
  const allowed = freeChapter || (user && (asset.userId === user.id
    || (story ? (await paidChapters(user.id, [asset.id])).paid.has(asset.id) : Boolean(await paidUnlock(user.id, asset.blockId)))));
  if (!allowed) return jsonError(user ? 403 : 401, "Unlock this first");
  const bytes = await getCiphertext(asset.storageKey);
  return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/octet-stream", "cache-control": "private, no-store", "content-length": String(bytes.length) } });
}
