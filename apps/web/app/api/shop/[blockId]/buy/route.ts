import { and, eq } from "drizzle-orm";
import { DELIVERY_NOTE_MAX } from "@tsunagu/core";
import { blocks, paymentRequests, shopOrders, users } from "@tsunagu/db";
import { chargeContext, chargeErrorResponse, createInstantCharge, ensureInvoice, receivingPocket, retryOnRetiredSlot, sleepIfAway } from "@/lib/charge";
import { db, jsonError, requireUser } from "@/lib/server";
import { releaseStaleCheckouts, shopBlock, unitsInCheckout, unitsLeft, unitsTaken } from "@/lib/shop";
import { priced, RatesUnavailableError } from "@/lib/local-pricing";
import { quoteShop, recheckInTx, recordShopDetails, shopQuoteInput, ShopQuoteRefused, type ShopQuote } from "@/lib/shop-quote";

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
    try {
      const issued = await ensureInvoice(already, "Shop order");
      return Response.json({ id: issued.id, orderId: o?.id, invoice: issued.invoiceAddress, paymentHash: issued.paymentHash, price: (issued.assetAmount + issued.platformFee).toString(), payAsset: issued.assetId });
    } catch (e) {
      const answer = chargeErrorResponse(e, "shop_hub_error");
      if (answer) return answer;
      throw e;
    }
  }
  const block = await shopBlock((await params).blockId);
  if (!block || block.status !== "live") return jsonError(404, "This isn't for sale right now");
  if (block.userId === user.id) return jsonError(400, "You can't buy your own item");
  const body = (await request.json().catch(() => null)) as { quantity?: unknown; deliveryId?: unknown; variantId?: unknown; code?: unknown; note?: unknown } | null;
  const input = { ...shopQuoteInput(body), from: user.id };
  const { quantity, deliveryId } = input;
  const note = typeof body?.note === "string" ? body.note.trim() : "";
  // Choice, delivery and code are priced together at today's rate (ADR-220, ADR-221).
  let quote: ShopQuote;
  try { quote = await quoteShop(block, await priced(block), input); } catch (e) {
    if (e instanceof RatesUnavailableError) return jsonError(503, e.message);
    if (e instanceof ShopQuoteRefused) return jsonError(e.status, e.message);
    throw e;
  }
  const total = quote.total;
  const delivery = block.config.delivery.find((d) => d.id === deliveryId);
  if (!delivery) return jsonError(400, `Choose how many (1 to ${block.config.maxPerOrder}) and how to get it`);
  if (note.length > DELIVERY_NOTE_MAX) return jsonError(400, `Keep the note under ${DELIVERY_NOTE_MAX + 1} characters`);
  if (delivery.kind === "courier" && note.length === 0) return jsonError(400, "Where should it be sent? Add the address in the note.");
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, block.userId));
  const creatorPocket = await receivingPocket(block.userId);
  if (!creatorPocket?.tokenCiphertext) return jsonError(409, `${creator?.name || creator?.handle} hasn't set up their pocket yet`);
  // Checkouts nobody paid give their units back first, so stock reflects what is really sold.
  await releaseStaleCheckouts(block.id);
  try {
    const created = await retryOnRetiredSlot(async () => {
      const context = await chargeContext(creatorPocket, block.asset);
      const recorded = await db.transaction(async (tx) => {
        await tx.select({ id: blocks.id }).from(blocks).where(eq(blocks.id, block.id)).for("update");
        const left = unitsLeft(block.config, await unitsTaken(block.id, tx));
        if (left !== null && left < quantity) return { soldOut: left, inCheckout: await unitsInCheckout(block.id, tx) } as const;
        const refused = await recheckInTx(tx, block, quote, quantity);
        if (refused) return { refused } as const;
        const req = await createInstantCharge(tx, {
          payeeUserId: block.userId, payeePocket: creatorPocket, payerUserId: user.id, blockId: block.id, purpose: "shop_item", price: total, idempotencyKey: idem, asset: block.asset, context,
        });
        if (!req) return null;
        const [order] = await tx.insert(shopOrders).values({
          blockId: block.id, buyerUserId: user.id, paymentRequestId: req.id, quantity,
          delivery: { id: delivery.id, kind: delivery.kind, label: delivery.label, fee: delivery.fee.toString() }, deliveryNote: note || null,
        }).returning({ id: shopOrders.id });
        if (order) await recordShopDetails(tx, order.id, block.id, quote);
        return { req, orderId: order?.id };
      });
      if (recorded === null || "soldOut" in recorded || "refused" in recorded) return recorded;
      return { req: await ensureInvoice(recorded.req, `${block.title}${quote.line.variant ? ` (${quote.line.variant.label})` : ""} × ${quantity}`), orderId: recorded.orderId };
    });
    if (created === null) return jsonError(409, `${creator?.name || creator?.handle} needs to open Tsunagu before this can be bought`);
    if ("refused" in created) return jsonError(409, created.refused ?? "This order can't be made right now.");
    if ("soldOut" in created) {
      // Units in someone's unpaid checkout are not sold: say so, and when they come back.
      const inCheckout = created.inCheckout ?? 0;
      const pending = inCheckout > 0 ? ` ${inCheckout === 1 ? "One more is" : `${inCheckout} more are`} in someone's checkout; if it isn't paid, it's back here within a few minutes.` : "";
      return jsonError(409, `${created.soldOut === 0 ? "Sold out for now." : `Only ${created.soldOut} left.`}${pending}`);
    }
    await sleepIfAway(creatorPocket);
    return Response.json({ id: created.req.id, orderId: created.orderId, invoice: created.req.invoiceAddress, paymentHash: created.req.paymentHash, price: total.toString(), listPrice: quote.listTotal.toString(), discount: quote.discount ? { code: quote.discount.code, off: quote.discount.off.toString() } : null, payAsset: created.req.assetId });
  } catch (e) {
    const answer = chargeErrorResponse(e, "shop_hub_error");
    if (answer) return answer;
    throw e;
  }
}
