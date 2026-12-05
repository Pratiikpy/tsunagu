import { and, eq } from "drizzle-orm";
import { hashPool, mediaAssets } from "@tsunagu/db";
import { db, jsonError, payments, requireUser } from "@/lib/server";
import { paidUnlock, unlockBlock } from "@/lib/unlocks";

/**
 * The sealed content key for a paid unlock, given only to the person who paid. It is useless
 * without the payment's secret, which only the payer's pocket holds.
 */
export async function GET(request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const block = await unlockBlock((await params).blockId);
  if (!block?.config.assetId) return jsonError(404, "No such unlock");
  const requestId = new URL(request.url).searchParams.get("request");
  if (requestId && /^[0-9a-f-]{36}$/.test(requestId)) await payments.reconcile(requestId).catch(() => null);
  const paid = await paidUnlock(user.id, block.id);
  if (!paid) return jsonError(403, "Unlock this first");
  const [slot] = await db.select({ wrapped: hashPool.wrappedKeys }).from(hashPool).where(and(eq(hashPool.paymentHash, paid.paymentHash), eq(hashPool.userId, block.userId)));
  const wrap = (slot?.wrapped as Record<string, string> | null)?.[block.config.assetId];
  if (!wrap) return jsonError(500, "This unlock's key is missing");
  const [asset] = await db.select({ mime: mediaAssets.mime, fileName: mediaAssets.fileName }).from(mediaAssets).where(eq(mediaAssets.id, block.config.assetId));
  return Response.json({ assetId: block.config.assetId, paymentHash: paid.paymentHash, wrap, mime: asset?.mime ?? "application/octet-stream", fileName: asset?.fileName ?? "file" });
}
