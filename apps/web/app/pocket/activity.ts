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
  tip: "Tip", unlock: "Unlock", shop_item: "Shop order", membership: "Club month", group_order: "Group order", join: "Group order",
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
    // A fan reads the tip they sent as a treat; the creator who received it reads a tip (VOCABULARY.md).
    const named = !incoming && r.purpose === "tip" ? "Treat" : kind;
    const item = r.item && r.item !== named ? r.item : null;
    return {
      id: r.id,
      // Money in reads by who sent it ("Tip from Hana"): a tip jar's title is written for fans
      // ("Send Hana a treat") and read as an instruction on the creator's own list (creator audit B-8).
      // Money out reads by what it was first ("Washi tape set"), then the kind and who it went to.
      title: incoming ? `${named} from ${who}` : item ?? named,
      detail: incoming ? item ?? named : `${named} to ${who}`,
      amount: (incoming ? r.amount : -(r.amount + r.fee)).toString(),
      asset: assetOf(r.asset),
      status: r.status as ActivityRow["status"],
      at: r.at.toISOString(),
      receipt: r.receipt,
    };
  });
}
