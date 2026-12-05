import { and, eq, isNull, sql } from "drizzle-orm";
import { platformFee } from "@tsunagu/core";
import { hashPool, paymentRequests, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { activePocket, isConnected } from "@/lib/payments";
import { db, decryptToken, gateway, jsonError, log, payments, pocketSettings, requireUser } from "@/lib/server";
import { unlockBlock } from "@/lib/unlocks";

/**
 * Start buying an unlock. The payment uses one of the creator's pooled hashes that already carries
 * this file's sealed key, so the secret the fan learns on paying is exactly what opens it.
 */
export async function POST(request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const idem = request.headers.get("idempotency-key");
  if (!idem || idem.length > 100) return jsonError(400, "Missing Idempotency-Key");
  const [already] = await db.select().from(paymentRequests).where(and(eq(paymentRequests.payerUserId, user.id), eq(paymentRequests.idempotencyKey, idem)));
  if (already) return Response.json({ id: already.id, invoice: already.invoiceAddress, paymentHash: already.paymentHash, price: (already.assetAmount + already.platformFee).toString() });

  const block = await unlockBlock((await params).blockId);
  if (!block || block.status !== "live" || !block.config.assetId) return jsonError(404, "This isn't for sale right now");
  if (block.userId === user.id) return jsonError(400, "You can't buy your own unlock");
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, block.userId));
  const creatorPocket = await activePocket(block.userId);
  if (!creatorPocket?.tokenCiphertext) return jsonError(409, `${creator?.name || creator?.handle} hasn't set up their pocket yet`);
  const price = block.config.price;
  const assetId = block.config.assetId;
  const { fee, payeeAmount } = platformFee(price, pocketSettings.platformFeeBasisPoints);
  try {
    const created = await db.transaction(async (tx) => {
      const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool)
        .where(and(eq(hashPool.userId, block.userId), isNull(hashPool.usedByRequestId), sql`${hashPool.wrappedKeys} ? ${assetId}`))
        .orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
      if (!slot) return null;
      const invoice = (await gateway.tenant("new_invoice", [{
        amount: `0x${payeeAmount.toString(16)}`, currency: "Fibd", description: `${block.title} (unlock)`, expiry: "0xe10",
        allow_trampoline_routing: true, final_expiry_delta: "0x5265c00", payment_hash: slot.hash, hash_algorithm: "ckb_hash",
      }], decryptToken(creatorPocket.tokenCiphertext as string))) as { invoice_address: string };
      const [req] = await tx.insert(paymentRequests).values({
        payeeUserId: block.userId, payerUserId: user.id, blockId: block.id, purpose: "unlock", paymentHash: slot.hash, invoiceAddress: invoice.invoice_address,
        assetId: "ckb", assetAmount: payeeAmount, kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: fee, idempotencyKey: idem,
      }).returning();
      if (!req) throw new Error("payment request insert returned nothing");
      await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
      return req;
    });
    if (!created) return jsonError(409, `${creator?.name || creator?.handle} needs to open Tsunagu before this can be unlocked`);
    if (!isConnected(creatorPocket)) {
      await gateway.evictTenant(creatorPocket.tenantId).then(() => payments.markEvicted(creatorPocket.id)).catch((e: unknown) => log.error("evict_failed", { error: String(e) }));
    }
    return Response.json({ id: created.id, invoice: created.invoiceAddress, paymentHash: created.paymentHash, price: price.toString() });
  } catch (e) {
    if (e instanceof HubError) { log.error("unlock_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again."); }
    throw e;
  }
}
