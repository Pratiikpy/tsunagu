import { and, eq, isNull } from "drizzle-orm";
import { DELIVERY_NOTE_MAX, platformFee, shopTotal } from "@tsunagu/core";
import { blocks, hashPool, paymentRequests, shopOrders, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { activePocket, isConnected } from "@/lib/payments";
import { db, decryptToken, gateway, jsonError, log, payments, pocketSettings, requireUser } from "@/lib/server";
import { shopBlock, unitsLeft, unitsTaken } from "@/lib/shop";

/**
 * Buy a shop item (F_Shop). The block row is locked while stock is counted, so two buyers cannot
 * both take the last unit. The order and its payment request are created together.
 */
export async function POST(request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const idem = request.headers.get("idempotency-key");
  if (!idem || idem.length > 100) return jsonError(400, "Missing Idempotency-Key");
  const [already] = await db.select().from(paymentRequests).where(and(eq(paymentRequests.payerUserId, user.id), eq(paymentRequests.idempotencyKey, idem)));
  if (already) {
    const [o] = await db.select({ id: shopOrders.id }).from(shopOrders).where(eq(shopOrders.paymentRequestId, already.id));
    return Response.json({ id: already.id, orderId: o?.id, invoice: already.invoiceAddress, paymentHash: already.paymentHash, price: (already.assetAmount + already.platformFee).toString() });
  }
  const block = await shopBlock((await params).blockId);
  if (!block || block.status !== "live") return jsonError(404, "This isn't for sale right now");
  if (block.userId === user.id) return jsonError(400, "You can't buy your own item");
  const body = (await request.json().catch(() => null)) as { quantity?: unknown; deliveryId?: unknown; note?: unknown } | null;
  const quantity = typeof body?.quantity === "number" ? body.quantity : NaN;
  const deliveryId = typeof body?.deliveryId === "string" ? body.deliveryId : "";
  const note = typeof body?.note === "string" ? body.note.trim() : "";
  const total = shopTotal(block.config, quantity, deliveryId);
  const delivery = block.config.delivery.find((d) => d.id === deliveryId);
  if (total === null || !delivery) return jsonError(400, `Choose how many (1 to ${block.config.maxPerOrder}) and how to get it`);
  if (note.length > DELIVERY_NOTE_MAX) return jsonError(400, `Keep the note under ${DELIVERY_NOTE_MAX + 1} characters`);
  if (delivery.kind === "courier" && note.length === 0) return jsonError(400, "Where should it be sent? Add the address in the note.");
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, block.userId));
  const creatorPocket = await activePocket(block.userId);
  if (!creatorPocket?.tokenCiphertext) return jsonError(409, `${creator?.name || creator?.handle} hasn't set up their pocket yet`);
  const { fee, payeeAmount } = platformFee(total, pocketSettings.platformFeeBasisPoints);
  try {
    const created = await db.transaction(async (tx) => {
      await tx.select({ id: blocks.id }).from(blocks).where(eq(blocks.id, block.id)).for("update");
      const left = unitsLeft(block.config, await unitsTaken(block.id, tx));
      if (left !== null && left < quantity) return { soldOut: left } as const;
      const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool)
        .where(and(eq(hashPool.userId, block.userId), isNull(hashPool.usedByRequestId)))
        .orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
      if (!slot) return null;
      const invoice = (await gateway.tenant("new_invoice", [{
        amount: `0x${payeeAmount.toString(16)}`, currency: "Fibd", description: `${block.title} × ${quantity}`, expiry: "0xe10",
        allow_trampoline_routing: true, final_expiry_delta: "0x5265c00", payment_hash: slot.hash, hash_algorithm: "ckb_hash",
      }], decryptToken(creatorPocket.tokenCiphertext as string))) as { invoice_address: string };
      const [req] = await tx.insert(paymentRequests).values({
        payeeUserId: block.userId, payerUserId: user.id, blockId: block.id, purpose: "shop_item", paymentHash: slot.hash, invoiceAddress: invoice.invoice_address,
        assetId: "ckb", assetAmount: payeeAmount, kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: fee, idempotencyKey: idem,
      }).returning();
      if (!req) throw new Error("payment request insert returned nothing");
      await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
      const [order] = await tx.insert(shopOrders).values({
        blockId: block.id, buyerUserId: user.id, paymentRequestId: req.id, quantity,
        delivery: { id: delivery.id, kind: delivery.kind, label: delivery.label, fee: delivery.fee.toString() }, deliveryNote: note || null,
      }).returning({ id: shopOrders.id });
      return { req, orderId: order?.id };
    });
    if (created === null) return jsonError(409, `${creator?.name || creator?.handle} needs to open Tsunagu before this can be bought`);
    if ("soldOut" in created) return jsonError(409, created.soldOut === 0 ? "Sold out" : `Only ${created.soldOut} left`);
    if (!isConnected(creatorPocket)) {
      await gateway.evictTenant(creatorPocket.tenantId).then(() => payments.markEvicted(creatorPocket.id)).catch((e: unknown) => log.error("evict_failed", { error: String(e) }));
    }
    return Response.json({ id: created.req.id, orderId: created.orderId, invoice: created.req.invoiceAddress, paymentHash: created.req.paymentHash, price: total.toString() });
  } catch (e) {
    if (e instanceof HubError) { log.error("shop_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again."); }
    throw e;
  }
}
