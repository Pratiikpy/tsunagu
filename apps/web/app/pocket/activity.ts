import "server-only";
import { alias } from "drizzle-orm/pg-core";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { assetOf, type AssetId } from "@tsunagu/core";
import { blocks, paymentRequests, receipts, users } from "@tsunagu/db";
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
/** What each kind of payment is called in the list (visual audit P3 #30: a club month read "Payment"). */
const PURPOSE: Record<string, string> = {
  tip: "Treat", unlock: "Unlock", shop_item: "Shop order", membership: "Club month", group_order: "Group order", join: "Group order",
  metered: "Chapter", invoice: "Bill", api_call: "App call", split_payout: "Split share", settle_up: "Settle-up", ask: "Paid request",
};

/** The signed-in person's recent payments, in and out, newest first. */
export async function recentActivity(userId: string, limit = 20): Promise<ActivityRow[]> {
  const payee = alias(users, "payee");
  const payer = alias(users, "payer");
  const rows = await db.select({
    id: paymentRequests.id, purpose: paymentRequests.purpose, status: paymentRequests.status,
    asset: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, at: paymentRequests.updatedAt,
    payeeId: paymentRequests.payeeUserId, payeeHandle: payee.handle, payeeName: payee.displayName, payerHandle: payer.handle, payerName: payer.displayName,
    receipt: receipts.publicSlug, item: blocks.title,
  }).from(paymentRequests)
    .innerJoin(payee, eq(payee.id, paymentRequests.payeeUserId))
    .leftJoin(payer, eq(payer.id, paymentRequests.payerUserId))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .leftJoin(blocks, eq(blocks.id, paymentRequests.blockId))
    .where(and(or(eq(paymentRequests.payeeUserId, userId), eq(paymentRequests.payerUserId, userId)), inArray(paymentRequests.status, [...SHOWN])))
    .orderBy(desc(paymentRequests.updatedAt)).limit(limit);
  return rows.map((r) => {
    const incoming = r.payeeId === userId;
    const kind = PURPOSE[r.purpose] ?? "Payment";
    // People by the name they chose, never a raw handle (fan audit F-11).
    const who = incoming ? (r.payerName || r.payerHandle || "Someone") : (r.payeeName || r.payeeHandle || "a creator");
    return {
      id: r.id,
      // What it was first, so the row reads on a phone ("Washi tape set"), then who and what kind.
      title: r.item && r.item !== kind ? r.item : kind,
      detail: `${kind} ${incoming ? "from" : "to"} ${who}`,
      amount: (incoming ? r.amount : -(r.amount + r.fee)).toString(),
      asset: assetOf(r.asset),
      status: r.status as ActivityRow["status"],
      at: r.at.toISOString(),
      receipt: r.receipt,
    };
  });
}
