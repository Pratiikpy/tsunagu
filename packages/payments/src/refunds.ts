import { and, eq, sql } from "drizzle-orm";
import type { PaymentRequestState } from "@tsunagu/core";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { auditLog, memberships, paymentRequests, refunds, type schema } from "@tsunagu/db";

type Db = NodePgDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

interface MovedRequest { readonly id: string; readonly purpose: string }

/**
 * What a refund's returning payment moving means (ADR-190). When it lands, the refund is paid and
 * the sale it returns reads "refunded" from then on (ADR-38: money that went back counts what the
 * payer put in, and is not earnings). A club month that went back ends the membership now. When
 * it can no longer land, the refund lets go of it so the creator can send it again.
 */
export async function onRefundMove(tx: Tx, req: MovedRequest, next: PaymentRequestState): Promise<void> {
  if (req.purpose !== "refund") return;
  if (next === "paid") {
    const [r] = await tx.update(refunds).set({ status: "paid", paidAt: new Date() })
      .where(and(eq(refunds.paymentRequestId, req.id), eq(refunds.status, "sending"))).returning();
    if (!r) return;
    const [source] = await tx.update(paymentRequests).set({ status: "refunded" })
      .where(and(eq(paymentRequests.id, r.sourceRequestId), eq(paymentRequests.status, "paid"))).returning();
    if (!source) return;
    await tx.insert(auditLog).values({ actor: "refund", action: "payment_status", subject: `payment_request:${source.id}`,
      before: { status: "paid" }, after: { status: "refunded" }, hubEvidence: { refundRequestId: req.id, refundPaymentHash: r.paymentHash } });
    if (source.purpose === "membership" && source.blockId && source.payerUserId) {
      await tx.update(memberships).set({ status: "cancelled", // Ended at this process's clock, the one every perks check reads (the database's may run seconds ahead).
        currentPeriodEnd: sql`least(${memberships.currentPeriodEnd}, ${new Date().toISOString()}::timestamptz)` })
        .where(and(eq(memberships.blockId, source.blockId), eq(memberships.memberUserId, source.payerUserId)));
    }
    return;
  }
  if (next === "failed" || next === "expired" || next === "refunded") {
    await tx.update(refunds).set({ paymentRequestId: null, paymentHash: null })
      .where(and(eq(refunds.paymentRequestId, req.id), eq(refunds.status, "sending")));
  }
}
