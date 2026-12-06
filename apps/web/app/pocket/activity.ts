import "server-only";
import { alias } from "drizzle-orm/pg-core";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { assetOf, type AssetId } from "@tsunagu/core";
import { paymentRequests, receipts, users } from "@tsunagu/db";
import { db } from "@/lib/server";

export interface ActivityRow {
  id: string;
  title: string;
  detail: string;
  /** Positive when money came in, negative when it went out. */
  amount: string;
  /** What `amount` is in. */
  asset: AssetId;
  status: "paid" | "held" | "waiting" | "refunded" | "failed";
  at: string;
  receipt: string | null;
}

const SHOWN = ["paid", "held", "waiting", "refunded", "failed"] as const;
const PURPOSE: Record<string, string> = { tip: "Treat" };

/** The signed-in person's recent payments, in and out, newest first. */
export async function recentActivity(userId: string, limit = 20): Promise<ActivityRow[]> {
  const payee = alias(users, "payee");
  const payer = alias(users, "payer");
  const rows = await db.select({
    id: paymentRequests.id, purpose: paymentRequests.purpose, status: paymentRequests.status,
    asset: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, at: paymentRequests.updatedAt,
    payeeId: paymentRequests.payeeUserId, payeeHandle: payee.handle, payerHandle: payer.handle, payerName: payer.displayName,
    receipt: receipts.publicSlug,
  }).from(paymentRequests)
    .innerJoin(payee, eq(payee.id, paymentRequests.payeeUserId))
    .leftJoin(payer, eq(payer.id, paymentRequests.payerUserId))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .where(and(or(eq(paymentRequests.payeeUserId, userId), eq(paymentRequests.payerUserId, userId)), inArray(paymentRequests.status, [...SHOWN])))
    .orderBy(desc(paymentRequests.updatedAt)).limit(limit);
  return rows.map((r) => {
    const incoming = r.payeeId === userId;
    const kind = PURPOSE[r.purpose] ?? "Payment";
    const who = incoming ? (r.payerName || r.payerHandle || "Someone") : `tsunagu/${r.payeeHandle ?? "?"}`;
    return {
      id: r.id,
      title: incoming ? `${kind} from ${who}` : `${kind} to ${who}`,
      detail: kind,
      amount: (incoming ? r.amount : -(r.amount + r.fee)).toString(),
      asset: assetOf(r.asset),
      status: r.status as ActivityRow["status"],
      at: r.at.toISOString(),
      receipt: r.receipt,
    };
  });
}
