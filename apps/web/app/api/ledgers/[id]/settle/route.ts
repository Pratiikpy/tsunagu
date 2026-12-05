import { and, eq, isNull } from "drizzle-orm";
import { grossForNet, platformFee } from "@tsunagu/core";
import { hashPool, ledgerSettlements, paymentRequests, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { isMember, ledgerView } from "@/lib/ledgers";
import { activePocket, isConnected } from "@/lib/payments";
import { db, decryptToken, gateway, jsonError, log, payments, pocketSettings, requireUser } from "@/lib/server";

/**
 * Pay what the simplified plan says I owe one person. The payer covers the 1% network fee so the
 * receiver gets the full amount and the debt clears exactly. Only my own debts can be paid here.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const ledgerId = (await params).id;
  if (!(await isMember(ledgerId, user.id))) return jsonError(404, "No such tab");
  const body = (await request.json().catch(() => null)) as { to?: unknown } | null;
  const to = typeof body?.to === "string" ? body.to : "";
  const view = await ledgerView(ledgerId);
  if (!view) return jsonError(404, "No such tab");
  if (view.settlements.some((s) => s.from === user.id && s.status === "paying")) return jsonError(409, "Your last payment here is still on its way");
  const owed = view.plan.find((p) => p.from === user.id && p.to === to);
  if (!owed) return jsonError(409, "You don't owe them anything now");
  const net = BigInt(owed.amount);
  const gross = grossForNet(net, pocketSettings.platformFeeBasisPoints);
  const { fee, payeeAmount } = platformFee(gross, pocketSettings.platformFeeBasisPoints);
  const receiverPocket = await activePocket(to);
  const [receiver] = await db.select({ handle: users.handle }).from(users).where(eq(users.id, to));
  if (!receiverPocket?.tokenCiphertext) return jsonError(409, `${receiver?.handle ?? "They"} hasn't set up a pocket yet`);
  try {
    const out = await db.transaction(async (tx) => {
      const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool)
        .where(and(eq(hashPool.userId, to), isNull(hashPool.usedByRequestId))).orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
      if (!slot) return null;
      const invoice = (await gateway.tenant("new_invoice", [{
        amount: `0x${payeeAmount.toString(16)}`, currency: "Fibd", description: `Settle up: ${view.title}`.slice(0, 120), expiry: "0xe10",
        allow_trampoline_routing: true, final_expiry_delta: "0x5265c00", payment_hash: slot.hash, hash_algorithm: "ckb_hash",
      }], decryptToken(receiverPocket.tokenCiphertext as string))) as { invoice_address: string };
      const [req] = await tx.insert(paymentRequests).values({
        payeeUserId: to, payerUserId: user.id, purpose: "settle_up", paymentHash: slot.hash, invoiceAddress: invoice.invoice_address,
        assetId: "ckb", assetAmount: payeeAmount, kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: fee,
        idempotencyKey: request.headers.get("idempotency-key") ?? `settle:${ledgerId}:${slot.id}`,
      }).returning();
      if (!req) throw new Error("payment request insert returned nothing");
      await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
      await tx.insert(ledgerSettlements).values({ ledgerId, fromUserId: user.id, toUserId: to, amount: payeeAmount, paymentRequestId: req.id });
      return req;
    });
    if (!out) return jsonError(409, `${receiver?.handle ?? "They"} needs to open Tsunagu before you can pay them`);
    if (!isConnected(receiverPocket)) {
      await gateway.evictTenant(receiverPocket.tenantId).then(() => payments.markEvicted(receiverPocket.id)).catch((e: unknown) => log.error("evict_failed", { error: String(e) }));
    }
    return Response.json({ id: out.id, invoice: out.invoiceAddress, paymentHash: out.paymentHash, price: gross.toString() });
  } catch (e) {
    if (e instanceof HubError) { log.error("settle_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again."); }
    throw e;
  }
}
