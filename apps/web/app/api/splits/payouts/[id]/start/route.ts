import { and, eq, isNull } from "drizzle-orm";
import { platformFee } from "@tsunagu/core";
import { hashPool, paymentRequests, splitPayouts, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { activePocket, isConnected } from "@/lib/payments";
import { db, decryptToken, gateway, jsonError, log, payments, pocketSettings, requireUser } from "@/lib/server";

/**
 * Start sending one share (LLD §6.6): a payment request issued for the collaborator, paid from the
 * owner's pocket. Every payment crosses the hub, which takes its 1% routing fee, so the owner sends
 * exactly the share and the collaborator receives it less that fee (ADR-21). A share in flight is
 * returned as is.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such share");
  const [row] = await db.select({ p: splitPayouts, owner: paymentRequests.payeeUserId }).from(splitPayouts)
    .innerJoin(paymentRequests, eq(splitPayouts.sourceRequestId, paymentRequests.id)).where(eq(splitPayouts.id, id));
  if (!row || row.owner !== user.id) return jsonError(404, "No such share");
  if (row.p.status !== "pending") return jsonError(409, "This share is already sent");
  const recipientPocket = await activePocket(row.p.recipientUserId);
  const [recipient] = await db.select({ handle: users.handle }).from(users).where(eq(users.id, row.p.recipientUserId));
  if (!recipientPocket?.tokenCiphertext) return jsonError(409, `${recipient?.handle ?? "They"} hasn't set up a pocket yet; the share waits for them`);
  try {
    const out = await db.transaction(async (tx) => {
      const [locked] = await tx.select().from(splitPayouts).where(eq(splitPayouts.id, id)).for("update");
      if (!locked || locked.status !== "pending") return { refuse: "This share is already sent" } as const;
      if (locked.paymentRequestId) {
        const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, locked.paymentRequestId));
        if (prev && ["open", "waiting", "held"].includes(prev.status) && prev.expiresAt > new Date()) return { req: prev };
      }
      const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool)
        .where(and(eq(hashPool.userId, row.p.recipientUserId), isNull(hashPool.usedByRequestId))).orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
      if (!slot) return { refuse: `${recipient?.handle ?? "They"} needs to open Tsunagu before their share can be sent` } as const;
      const { fee, payeeAmount } = platformFee(locked.assetAmount, pocketSettings.platformFeeBasisPoints);
      const invoice = (await gateway.tenant("new_invoice", [{
        amount: `0x${payeeAmount.toString(16)}`, currency: "Fibd", description: "Split share", expiry: "0xe10",
        allow_trampoline_routing: true, final_expiry_delta: "0x5265c00", payment_hash: slot.hash, hash_algorithm: "ckb_hash",
      }], decryptToken(recipientPocket.tokenCiphertext as string))) as { invoice_address: string };
      const [req] = await tx.insert(paymentRequests).values({
        payeeUserId: row.p.recipientUserId, payerUserId: user.id, purpose: "split_payout", paymentHash: slot.hash, invoiceAddress: invoice.invoice_address,
        assetId: "ckb", assetAmount: payeeAmount, kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: fee, idempotencyKey: `split:${id}:${slot.id}`,
      }).returning();
      if (!req) throw new Error("payment request insert returned nothing");
      await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
      await tx.update(splitPayouts).set({ paymentRequestId: req.id, paymentHash: slot.hash, attempts: locked.attempts + 1 }).where(eq(splitPayouts.id, id));
      return { req };
    });
    if ("refuse" in out) return jsonError(409, out.refuse ?? "This share can't be sent now");
    if (!isConnected(recipientPocket)) {
      await gateway.evictTenant(recipientPocket.tenantId).then(() => payments.markEvicted(recipientPocket.id)).catch((e: unknown) => log.error("evict_failed", { error: String(e) }));
    }
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: (out.req.assetAmount + out.req.platformFee).toString() });
  } catch (e) {
    if (e instanceof HubError) { log.error("split_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Try again."); }
    throw e;
  }
}
