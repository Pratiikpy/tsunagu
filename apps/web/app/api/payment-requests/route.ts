import { and, eq, isNull } from "drizzle-orm";
import { formatCkb, platformFee, tipAmountAllowed, validateMessage } from "@tsunagu/core";
import { hashPool, messages, paymentRequests, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { liveTipBlock } from "@/lib/blocks";
import { activePocket, isConnected } from "@/lib/payments";
import { db, decryptToken, gateway, jsonError, log, payments, pocketSettings, requireUser } from "@/lib/server";

/** Start a tip: claim one of the creator's pool hashes and create her payment request. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const idem = request.headers.get("idempotency-key");
  if (!idem || idem.length > 100) return jsonError(400, "Missing Idempotency-Key");
  const [already] = await db.select().from(paymentRequests).where(and(eq(paymentRequests.payerUserId, user.id), eq(paymentRequests.idempotencyKey, idem)));
  if (already) return Response.json({ id: already.id, invoice: already.invoiceAddress, paymentHash: already.paymentHash, price: (already.assetAmount + already.platformFee).toString() });

  const body = (await request.json().catch(() => null)) as { handle?: unknown; blockId?: unknown; price?: unknown; message?: unknown } | null;
  if (typeof body?.handle !== "string" || typeof body.blockId !== "string" || typeof body.price !== "string" || !/^\d{1,30}$/.test(body.price)) {
    return jsonError(400, "Missing creator, tip jar or amount");
  }
  const price = BigInt(body.price);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (message && !validateMessage(message).ok) return jsonError(400, "Notes are at most 280 characters");

  const [payee] = await db.select({ id: users.id, handle: users.handle, displayName: users.displayName }).from(users).where(eq(users.handle, body.handle));
  if (!payee) return jsonError(404, "No one has this link");
  if (payee.id === user.id) return jsonError(400, "You can't tip yourself");
  // The creator's own tip jar decides what may be paid: its amounts, and whether notes are taken.
  const block = await liveTipBlock(payee.id, body.blockId);
  if (!block) return jsonError(404, "This tip jar is no longer on the page");
  if (!tipAmountAllowed(block.config, price)) {
    const offered = block.config.amounts.map((a) => `${formatCkb(a)} CKB`).join(", ");
    return jsonError(400, block.config.anyAmount ? "Treats are between 1 and 100,000 CKB" : `This tip jar takes ${offered}`);
  }
  if (message && !block.config.messages) return jsonError(400, "This tip jar doesn't take notes");
  const payeePocket = await activePocket(payee.id);
  if (!payeePocket?.tokenCiphertext) return jsonError(409, `${payee.displayName || payee.handle} hasn't set up their pocket yet`);

  const { fee, payeeAmount } = platformFee(price, pocketSettings.platformFeeBasisPoints);
  try {
    const created = await db.transaction(async (tx) => {
      const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool)
        .where(and(eq(hashPool.userId, payee.id), isNull(hashPool.usedByRequestId)))
        .orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
      if (!slot) return null;
      const invoice = (await gateway.tenant("new_invoice", [{
        amount: `0x${payeeAmount.toString(16)}`, currency: "Fibd", description: `Tip for ${payee.handle}`, expiry: "0xe10",
        allow_trampoline_routing: true, final_expiry_delta: "0x5265c00", payment_hash: slot.hash, hash_algorithm: "ckb_hash",
      }], decryptToken(payeePocket.tokenCiphertext as string))) as { invoice_address: string };
      const [req] = await tx.insert(paymentRequests).values({
        payeeUserId: payee.id, payerUserId: user.id, blockId: block.id, purpose: "tip", paymentHash: slot.hash, invoiceAddress: invoice.invoice_address,
        assetId: "ckb", assetAmount: payeeAmount, kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: fee, idempotencyKey: idem,
      }).returning();
      if (!req) throw new Error("payment request insert returned nothing");
      await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
      if (message) await tx.insert(messages).values({ paymentRequestId: req.id, body: message, public: true });
      return req;
    });
    if (!created) return jsonError(409, `${payee.displayName || payee.handle} needs to open Tsunagu before this can be bought`);
    // T-16: while the creator is away, keep her tenant asleep so the payment waits (bounded) instead of hanging.
    if (!isConnected(payeePocket)) {
      await gateway.evictTenant(payeePocket.tenantId)
        .then(() => payments.markEvicted(payeePocket.id))
        .catch((e: unknown) => log.error("evict_failed", { error: String(e) }));
    }
    return Response.json({ id: created.id, invoice: created.invoiceAddress, paymentHash: created.paymentHash, price: price.toString() });
  } catch (e) {
    if (e instanceof HubError) {
      log.error("payment_request_hub_error", { error: e.message });
      return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again.");
    }
    throw e;
  }
}

export const dynamic = "force-dynamic";
