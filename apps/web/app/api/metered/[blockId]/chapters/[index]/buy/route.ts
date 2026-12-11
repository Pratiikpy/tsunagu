import { and, eq } from "drizzle-orm";
import { chapterPurchases, paymentRequests, users } from "@tsunagu/db";
import { chargeContext, chargeErrorResponse, createInstantCharge, ensureInvoice, liveOrPaid, lockPurchase, receivingPocket, retryOnRetiredSlot, sleepIfAway } from "@/lib/charge";
import { keptFreeChapters, meteredBlock, paidChapters } from "@/lib/metered";
import { db, jsonError, requireUser } from "@/lib/server";
import { priced, RatesUnavailableError } from "@/lib/local-pricing";

/**
 * Buy one chapter (F_Player). The payment uses a pooled hash that already carries this chapter's
 * sealed key, so paying is what opens it. Buying a chapter already paid or on its way is refused.
 */
export async function POST(request: Request, { params }: { params: Promise<{ blockId: string; index: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { blockId, index } = await params;
  const block = await meteredBlock(blockId);
  const i = Number(index);
  const chapter = block?.config.chapters[i];
  if (!block || block.status !== "live" || !chapter || !Number.isInteger(i)) return jsonError(404, "No such chapter");
  if (block.userId === user.id) return jsonError(400, "You can't buy your own chapter");
  let config;
  try { config = await priced(block); } catch (e) {
    if (e instanceof RatesUnavailableError) return jsonError(503, e.message);
    throw e;
  }
  if (i === 0 && block.config.firstFree) return jsonError(409, "The first chapter is free");
  // Opened while it was free: it is theirs already (ADR-42), so it is never sold to them.
  if ((await keptFreeChapters(user.id, block.id)).has(chapter.assetId)) return jsonError(409, "You already have this chapter: you heard it while it was free");
  const mine = await paidChapters(user.id, [chapter.assetId]);
  if (mine.paid.has(chapter.assetId)) return jsonError(409, "You already have this chapter");
  if (mine.pending.has(chapter.assetId)) return jsonError(409, "This chapter's payment is on its way");
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, block.userId));
  const creatorPocket = await receivingPocket(block.userId);
  if (!creatorPocket?.tokenCiphertext) return jsonError(409, `${creator?.name || creator?.handle} hasn't set up their pocket yet`);
  const idem = request.headers.get("idempotency-key");
  try {
    const req = await retryOnRetiredSlot(async () => {
      const context = await chargeContext(creatorPocket, block.asset);
      const recorded = await db.transaction(async (tx) => {
        // One buyer, one chapter: a second buy sent at the same moment waits here, then sees the first.
        await lockPurchase(tx, user.id, `chapter:${chapter.assetId}`);
        const [prior] = await tx.select({ id: paymentRequests.id }).from(chapterPurchases).innerJoin(paymentRequests, eq(chapterPurchases.paymentRequestId, paymentRequests.id))
          .where(and(eq(chapterPurchases.buyerUserId, user.id), eq(chapterPurchases.mediaAssetId, chapter.assetId), liveOrPaid()));
        if (prior) throw new AlreadyBuying();
        const r = await createInstantCharge(tx, {
          payeeUserId: block.userId, payeePocket: creatorPocket, payerUserId: user.id, blockId: block.id, purpose: "metered", price: config.pricePerChapter,
          idempotencyKey: idem ?? `chapter:${chapter.assetId}:${user.id}:${Date.now()}`, requireWrapFor: chapter.assetId, asset: block.asset, context,
        });
        if (r) await tx.insert(chapterPurchases).values({ paymentRequestId: r.id, mediaAssetId: chapter.assetId, buyerUserId: user.id });
        return r;
      });
      return recorded && ensureInvoice(recorded, `${block.title}, chapter ${i + 1}`);
    });
    if (!req) return jsonError(409, `${creator?.name || creator?.handle} needs to open Tsunagu before this chapter can be bought`);
    await sleepIfAway(creatorPocket);
    return Response.json({ id: req.id, invoice: req.invoiceAddress, paymentHash: req.paymentHash, price: config.pricePerChapter.toString(), payAsset: req.assetId });
  } catch (e) {
    if (e instanceof AlreadyBuying) return jsonError(409, "This chapter's payment is on its way");
    const answer = chargeErrorResponse(e, "chapter_hub_error");
    if (answer) return answer;
    throw e;
  }
}

/** A buy of this chapter by this buyer is already paid or under way. */
class AlreadyBuying extends Error {}
