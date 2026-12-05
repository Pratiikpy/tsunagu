import { eq } from "drizzle-orm";
import { chapterPurchases, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { createInstantCharge } from "@/lib/charge";
import { meteredBlock, paidChapters } from "@/lib/metered";
import { activePocket, isConnected } from "@/lib/payments";
import { db, gateway as gw, jsonError, log, payments, requireUser } from "@/lib/server";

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
  if (i === 0 && block.config.firstFree) return jsonError(409, "The first chapter is free");
  const mine = await paidChapters(user.id, [chapter.assetId]);
  if (mine.paid.has(chapter.assetId)) return jsonError(409, "You already have this chapter");
  if (mine.pending.has(chapter.assetId)) return jsonError(409, "This chapter's payment is on its way");
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, block.userId));
  const creatorPocket = await activePocket(block.userId);
  if (!creatorPocket?.tokenCiphertext) return jsonError(409, `${creator?.name || creator?.handle} hasn't set up their pocket yet`);
  try {
    const req = await db.transaction(async (tx) => {
      const r = await createInstantCharge(tx, {
        payeeUserId: block.userId, payerUserId: user.id, blockId: block.id, purpose: "metered", price: block.config.pricePerChapter,
        description: `${block.title}, chapter ${i + 1}`, payeeToken: creatorPocket.tokenCiphertext as string,
        idempotencyKey: request.headers.get("idempotency-key") ?? `chapter:${chapter.assetId}:${user.id}:${Date.now()}`, requireWrapFor: chapter.assetId,
      });
      if (r) await tx.insert(chapterPurchases).values({ paymentRequestId: r.id, mediaAssetId: chapter.assetId, buyerUserId: user.id });
      return r;
    });
    if (!req) return jsonError(409, `${creator?.name || creator?.handle} needs to open Tsunagu before this chapter can be bought`);
    if (!isConnected(creatorPocket)) {
      await gw.evictTenant(creatorPocket.tenantId).then(() => payments.markEvicted(creatorPocket.id)).catch((e: unknown) => log.error("evict_failed", { error: String(e) }));
    }
    return Response.json({ id: req.id, invoice: req.invoiceAddress, paymentHash: req.paymentHash, price: block.config.pricePerChapter.toString() });
  } catch (e) {
    if (e instanceof HubError) { log.error("chapter_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Nothing was charged."); }
    throw e;
  }
}
