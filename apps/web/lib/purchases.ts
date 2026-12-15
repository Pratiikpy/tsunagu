import "server-only";
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { assetOf, type AssetId } from "@tsunagu/core";
import { blocks, campaignParticipants, campaigns, paymentRequests, receipts, refunds, shopOrders, users } from "@tsunagu/db";
import { purposeLabel } from "./purposes";
import { db } from "./server";

export type PurchaseSection = "holds" | "shop" | "unlocks" | "clubs" | "other";

/** One thing a person paid for, as their "My purchases" list shows it (ADR-194). */
export interface Purchase {
  id: string;
  section: PurchaseSection;
  title: string;
  /** Who was paid, as their page names them, and their handle for links. */
  payeeName: string; payeeHandle: string;
  /** Everything they paid, fee included. */
  paid: string; assetId: AssetId;
  at: string;
  /** Where the thing itself is: the unlock, the order tracker, the club, the order or goal. */
  href: string;
  /** The receipt, once there is one. */
  receiptSlug: string | null;
  /** A plain state word: Held, Paid, Sent, Received, Refunded, Returned, Refund on its way. */
  state: string;
}

const LISTED = ["held", "waiting", "paid", "refunded"] as const;
/** Money that moved for other reasons: not something the person bought. */
const NOT_PURCHASES = ["refund", "split_payout", "settle_up", "api_call"];

function sectionOf(purpose: string): PurchaseSection {
  if (purpose === "group_order" || purpose === "goal" || purpose === "ask") return "holds";
  if (purpose === "shop_item") return "shop";
  if (purpose === "unlock" || purpose === "metered") return "unlocks";
  if (purpose === "membership") return "clubs";
  return "other";
}

/**
 * Everything a person paid for, newest first: holds still waiting, shop orders with where they
 * are, unlocks and chapters, club months, treats and bills, each with its receipt and any refund.
 */
export async function purchasesOf(userId: string, limit = 200): Promise<Purchase[]> {
  const payee = alias(users, "purchase_payee");
  const rows = await db.select({
    id: paymentRequests.id, purpose: paymentRequests.purpose, status: paymentRequests.status, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee,
    asset: paymentRequests.assetId, at: paymentRequests.updatedAt, heldAt: paymentRequests.heldAt, blockId: paymentRequests.blockId, title: blocks.title,
    handle: payee.handle, name: payee.displayName, receipt: receipts.publicSlug, orderId: shopOrders.id, fulfilment: shopOrders.fulfilmentStatus, qty: shopOrders.quantity,
    campaignId: campaigns.id, campaignStatus: campaigns.status, refund: refunds.status, refundReq: refunds.paymentRequestId,
  }).from(paymentRequests)
    .innerJoin(payee, eq(payee.id, paymentRequests.payeeUserId))
    .leftJoin(blocks, eq(blocks.id, paymentRequests.blockId))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .leftJoin(shopOrders, eq(shopOrders.paymentRequestId, paymentRequests.id))
    .leftJoin(campaignParticipants, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .leftJoin(campaigns, eq(campaigns.id, campaignParticipants.campaignId))
    .leftJoin(refunds, eq(refunds.sourceRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.payerUserId, userId), inArray(paymentRequests.status, [...LISTED]), notInArray(paymentRequests.purpose, NOT_PURCHASES)))
    .orderBy(desc(paymentRequests.updatedAt)).limit(limit);
  return rows
    // A hold that went back without ever being held was never a purchase.
    .filter((r) => !(r.status === "refunded" && !r.heldAt))
    .map((r) => {
      const section = sectionOf(r.purpose);
      const handle = r.handle ?? "";
      // A tip's block title is written for the fan's button ("Send Hana a treat"); a receipt names what it was.
      const named = r.purpose === "treat" ? `Treat for ${r.name || handle}` : r.title?.trim() || purposeLabel(r.purpose);
      const title = named + (r.qty && r.qty > 1 ? ` × ${r.qty}` : "");
      const href = r.orderId ? `/shop-orders/${r.orderId}`
        : r.campaignId && r.purpose !== "ask" ? `/${handle}/order/${r.campaignId}`
        : r.purpose === "ask" ? "/pocket/held"
        : r.purpose === "unlock" ? `/${handle}/unlock${r.blockId ? `?b=${r.blockId}` : ""}`
        : r.purpose === "metered" ? `/${handle}/listen${r.blockId ? `?b=${r.blockId}` : ""}`
        : r.purpose === "membership" ? "/clubs"
        : r.receipt ? `/r/${r.receipt}` : `/${handle}`;
      const creatorRefunded = r.refund === "paid";
      const state = creatorRefunded ? "Refunded"
        : r.refund === "sending" && r.refundReq ? "Refund on its way"
        : r.status === "refunded" ? "Returned"
        : r.status === "held" || r.status === "waiting" ? (section === "holds" ? "Held" : "On its way")
        : r.orderId ? (r.fulfilment === "received" ? "Received" : r.fulfilment === "sent" ? "Sent" : "Paid, to send")
        : "Paid";
      return {
        id: r.id, section, title, payeeName: r.name || handle, payeeHandle: handle, paid: (r.amount + r.fee).toString(), assetId: assetOf(r.asset),
        at: r.at.toISOString(), href, receiptSlug: r.receipt, state,
      };
    });
}
