import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { nextPaymentRequestState, isFinal, type HubObservation, type PaymentRequestState } from "@tsunagu/core";
import { auditLog, paymentRequests, pockets, receipts, users } from "@tsunagu/db";
import { db, decryptToken, gateway } from "./server";

export async function activePocket(userId: string) {
  const [p] = await db.select().from(pockets).where(and(eq(pockets.userId, userId), eq(pockets.status, "active"), eq(pockets.role, "main")));
  return p ?? null;
}

/** Pockets seen within this window count as connected: no T-16 eviction for them. */
const CONNECTED_MS = 60_000;

export async function touchPocket(userId: string): Promise<void> {
  await db.update(pockets).set({ lastSeenAt: new Date() })
    .where(and(eq(pockets.userId, userId), eq(pockets.status, "active"),
      sql`(${pockets.lastSeenAt} IS NULL OR ${pockets.lastSeenAt} < now() - interval '10 seconds')`));
}

export function isConnected(p: { lastSeenAt: Date | null }): boolean {
  return p.lastSeenAt !== null && Date.now() - p.lastSeenAt.getTime() < CONNECTED_MS;
}

/** Read the hub, move the state machine, and record the evidence (LLD §3 invariant). */
export async function reconcile(requestId: string): Promise<PaymentRequestState | null> {
  const [req] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, requestId));
  if (!req) return null;
  if (isFinal(req.status)) return req.status;
  const payee = await activePocket(req.payeeUserId);
  const payer = req.payerUserId ? await activePocket(req.payerUserId) : null;
  if (!payee?.tokenCiphertext) return req.status;
  const invoice = (await gateway.tenant("get_invoice", [{ payment_hash: req.paymentHash }], decryptToken(payee.tokenCiphertext)).catch(() => null)) as { status?: HubObservation["invoice"] } | null;
  const payment = payer?.tokenCiphertext
    ? ((await gateway.tenant("get_payment", [{ payment_hash: req.paymentHash }], decryptToken(payer.tokenCiphertext)).catch(() => null)) as { status?: HubObservation["payer"] } | null)
    : null;
  const delivery = (await gateway.paymentDelivery(req.paymentHash).catch(() => null)) as { status?: string } | null;
  if (!invoice?.status) return req.status;
  const deliveryStatus = delivery?.status === "deferred" ? "Deferred" : delivery?.status === "dispatching" ? "Dispatching" : delivery?.status === "in_flight" ? "InFlight" : null;
  const obs: HubObservation = { invoice: invoice.status, payer: payment?.status ?? null, delivery: deliveryStatus };
  const next = nextPaymentRequestState(req.status, obs);
  if (next !== req.status) {
    await db.transaction(async (tx) => {
      const updated = await tx.update(paymentRequests).set({ status: next })
        .where(and(eq(paymentRequests.id, req.id), eq(paymentRequests.status, req.status))).returning({ id: paymentRequests.id });
      if (!updated.length) return; // another reader already moved it
      await tx.insert(auditLog).values({ actor: "reconciler", action: "payment_status", subject: `payment_request:${req.id}`,
        before: { status: req.status }, after: { status: next }, hubEvidence: { invoice, payment, delivery } });
      if (next === "paid") {
        const [payeeUser] = await tx.select({ handle: users.handle }).from(users).where(eq(users.id, req.payeeUserId));
        const [payerUser] = req.payerUserId ? await tx.select({ handle: users.handle, displayName: users.displayName }).from(users).where(eq(users.id, req.payerUserId)) : [];
        await tx.insert(receipts).values({
          paymentRequestId: req.id, publicSlug: randomBytes(9).toString("base64url"),
          payerLabel: payerUser?.handle ?? payerUser?.displayName ?? "Someone", payeeHandle: payeeUser?.handle ?? "",
          summary: { amount: req.assetAmount.toString(), fee: req.platformFee.toString(), asset: req.assetId, purpose: req.purpose, paidAt: new Date().toISOString() },
        }).onConflictDoNothing();
      }
    });
  }
  return next;
}
