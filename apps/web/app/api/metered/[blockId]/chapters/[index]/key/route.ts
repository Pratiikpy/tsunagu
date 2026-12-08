import { and, eq } from "drizzle-orm";
import { freeChapterListeners, hashPool, mediaAssets } from "@tsunagu/db";
import { meteredBlock, paidChapters, provenChapter } from "@/lib/metered";
import { currentUser, db, jsonError, payments } from "@/lib/server";

/**
 * A chapter's key: open for the free first chapter, and kept for those who opened it while it was
 * free; otherwise the sealed key for the listener who paid for it (useless without the payment's
 * secret, which only their pocket holds).
 */
export async function GET(request: Request, { params }: { params: Promise<{ blockId: string; index: string }> }) {
  const { blockId, index } = await params;
  const block = await meteredBlock(blockId);
  const i = Number(index);
  const chapter = block?.config.chapters[i];
  if (!block || !chapter) return jsonError(404, "No such chapter");
  const [asset] = await db.select({ mime: mediaAssets.mime }).from(mediaAssets).where(eq(mediaAssets.id, chapter.assetId));
  const mime = asset?.mime ?? (block.config.kind === "video" ? "video/mp4" : "audio/mpeg");
  const user = await currentUser();
  if (i === 0 && block.config.firstFree && block.config.freeKey) {
    // Remember who opened it while it was free: they keep it if the creator makes it paid (ADR-42).
    if (user) {
      await db.insert(freeChapterListeners).values({ blockId: block.id, mediaAssetId: chapter.assetId, userId: user.id, contentKey: block.config.freeKey })
        .onConflictDoNothing();
    }
    return Response.json({ assetId: chapter.assetId, mime, free: true, key: block.config.freeKey });
  }
  if (!user) return jsonError(401, "Sign in to listen");
  // It was free when this person opened it, and stays theirs (QA area C, finding 7).
  const [kept] = await db.select({ key: freeChapterListeners.contentKey }).from(freeChapterListeners)
    .where(and(eq(freeChapterListeners.mediaAssetId, chapter.assetId), eq(freeChapterListeners.userId, user.id)));
  if (kept) return Response.json({ assetId: chapter.assetId, mime, free: true, key: kept.key });
  // Just bought: the payment's secret proves it, and the hub's record is read in the background.
  const proven = await provenChapter(user.id, chapter.assetId, request.headers.get("x-payment-secret"));
  if (proven && proven.status !== "paid") void payments.reconcile(proven.requestId).catch(() => null);
  const mine = proven ? null : await paidChapters(user.id, [chapter.assetId]);
  const paid = proven ?? mine?.paid.get(chapter.assetId);
  if (!paid) return jsonError(403, mine?.pending.has(chapter.assetId) ? "This chapter's payment is on its way" : "Buy this chapter first");
  const [slot] = await db.select({ wrapped: hashPool.wrappedKeys }).from(hashPool).where(and(eq(hashPool.paymentHash, paid.paymentHash), eq(hashPool.userId, block.userId)));
  const wrap = (slot?.wrapped as Record<string, string> | null)?.[chapter.assetId];
  if (!wrap) return jsonError(500, "This chapter's key is missing");
  return Response.json({ assetId: chapter.assetId, mime, free: false, paymentHash: paid.paymentHash, wrap });
}
