import { and, eq, isNull } from "drizzle-orm";
import { platformFee } from "@tsunagu/core";
import { hashPool, invoices, paymentRequests } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { invoiceBySlug } from "@/lib/invoices";
import { activePocket, isConnected } from "@/lib/payments";
import { db, decryptToken, gateway, jsonError, log, payments, pocketSettings, requireUser } from "@/lib/server";

/**
 * Pay an invoice from its link (F_InvoicePay). The invoice row is locked: one payment at a time,
 * and a paid or cancelled invoice cannot be paid again.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await invoiceBySlug((await params).slug);
  if (!view) return jsonError(404, "No such bill");
  if (view.issuerId === user.id) return jsonError(400, "You can't pay your own invoice");
  if (view.state === "paid") return jsonError(409, "This bill is already paid");
  if (view.state === "void") return jsonError(409, `${view.issuerName} cancelled this bill`);
  const issuerPocket = await activePocket(view.issuerId);
  if (!issuerPocket?.tokenCiphertext) return jsonError(409, `${view.issuerName} hasn't set up their pocket yet`);
  const total = BigInt(view.total);
  const { fee, payeeAmount } = platformFee(total, pocketSettings.platformFeeBasisPoints);
  try {
    const out = await db.transaction(async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, view.id)).for("update");
      if (!inv || inv.status !== "open") return { refuse: "This bill can't be paid now" } as const;
      if (inv.paymentRequestId) {
        const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, inv.paymentRequestId));
        if (prev && ["open", "waiting", "held"].includes(prev.status) && prev.expiresAt > new Date()) {
          if (prev.payerUserId !== user.id) return { refuse: "Someone is paying this bill right now" } as const;
          return { req: prev };
        }
      }
      const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool)
        .where(and(eq(hashPool.userId, view.issuerId), isNull(hashPool.usedByRequestId))).orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
      if (!slot) return null;
      const invoice = (await gateway.tenant("new_invoice", [{
        amount: `0x${payeeAmount.toString(16)}`, currency: "Fibd", description: `${view.number} ${view.title}`.slice(0, 120), expiry: "0xe10",
        allow_trampoline_routing: true, final_expiry_delta: "0x5265c00", payment_hash: slot.hash, hash_algorithm: "ckb_hash",
      }], decryptToken(issuerPocket.tokenCiphertext as string))) as { invoice_address: string };
      const [req] = await tx.insert(paymentRequests).values({
        payeeUserId: view.issuerId, payerUserId: user.id, purpose: "invoice", paymentHash: slot.hash, invoiceAddress: invoice.invoice_address,
        assetId: "ckb", assetAmount: payeeAmount, kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: fee, idempotencyKey: `invoice:${view.id}:${slot.id}`,
      }).returning();
      if (!req) throw new Error("payment request insert returned nothing");
      await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
      await tx.update(invoices).set({ paymentRequestId: req.id }).where(eq(invoices.id, view.id));
      return { req };
    });
    if (out === null) return jsonError(409, `${view.issuerName} needs to open Tsunagu before this bill can be paid`);
    if ("refuse" in out) return jsonError(409, out.refuse ?? "This bill can't be paid now");
    if (!isConnected(issuerPocket)) {
      await gateway.evictTenant(issuerPocket.tenantId).then(() => payments.markEvicted(issuerPocket.id)).catch((e: unknown) => log.error("evict_failed", { error: String(e) }));
    }
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: total.toString() });
  } catch (e) {
    if (e instanceof HubError) { log.error("bill_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again."); }
    throw e;
  }
}
