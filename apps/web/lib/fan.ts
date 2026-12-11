import "server-only";
import { and, desc, eq, inArray, max } from "drizzle-orm";
import { assetOf, type AssetId } from "@tsunagu/core";
import { asks, blocks, campaignParticipants, invoices, paymentRequests, shopOrders, users } from "@tsunagu/db";
import { activePocket } from "./payments";
import { db } from "./server";

/** A creator this person has paid or holds money for, newest first. */
export interface SupportedCreator { handle: string; name: string }

/** The creators a fan supports (paid, held or waiting), newest first, up to `limit`. */
export async function supportedCreators(userId: string, limit = 6): Promise<SupportedCreator[]> {
  const rows = await db.select({ handle: users.handle, name: users.displayName, last: max(paymentRequests.updatedAt) })
    .from(paymentRequests).innerJoin(users, eq(users.id, paymentRequests.payeeUserId))
    .where(and(eq(paymentRequests.payerUserId, userId), inArray(paymentRequests.status, ["paid", "held", "waiting"])))
    .groupBy(users.handle, users.displayName)
    .orderBy(desc(max(paymentRequests.updatedAt))).limit(limit);
  return rows.filter((r): r is typeof r & { handle: string } => Boolean(r.handle)).map((r) => ({ handle: r.handle, name: r.name || r.handle }));
}

/** A payment sent while its creator was away: on its way, not yet accepted (F-13). */
export interface WaitingPayment {
  id: string; handle: string; creator: string; what: string; purpose: string;
  amount: string; assetId: AssetId; returnsAt: string | null;
}

/** Payments this person sent that wait for the creator to come online; each is released back to them at `returnsAt` if not accepted. */
export async function waitingForFan(userId: string): Promise<WaitingPayment[]> {
  const rows = await db.select({
    id: paymentRequests.id, purpose: paymentRequests.purpose, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee,
    assetId: paymentRequests.assetId, returnsAt: paymentRequests.lockExpiresAt, handle: users.handle, name: users.displayName, title: blocks.title,
  }).from(paymentRequests)
    .innerJoin(users, eq(users.id, paymentRequests.payeeUserId))
    .leftJoin(blocks, eq(blocks.id, paymentRequests.blockId))
    .where(and(eq(paymentRequests.payerUserId, userId), eq(paymentRequests.status, "waiting")))
    .orderBy(desc(paymentRequests.createdAt)).limit(50);
  return rows.filter((r) => r.handle).map((r) => ({
    id: r.id, handle: r.handle as string, creator: r.name || (r.handle as string), what: r.title ?? PURPOSE_WORD[r.purpose] ?? "A payment",
    purpose: r.purpose, amount: (r.amount + r.fee).toString(), assetId: assetOf(r.assetId), returnsAt: r.returnsAt?.toISOString() ?? null,
  }));
}

const PURPOSE_WORD: Record<string, string> = { tip: "A treat", shop: "A shop order", unlock: "An unlock", membership: "A club month", bill: "A bill", chapter: "A chapter" };

/**
 * Has this person a pocket at all (any device)? A pay sheet shown to someone without one leads with
 * setting one up rather than a pay button that can only refuse (F-3). Read from the database only:
 * whether this device can open it is learnt when paying, and the guide handles another device.
 */
export async function hasPocket(userId: string): Promise<boolean> {
  return Boolean((await activePocket(userId))?.tokenCiphertext);
}

/** Where the thing a payment bought lives now, for its payer: an order to follow, a file to open, an answer to read (F-10). */
export interface LiveItem { href: string; label: string }

export async function liveItemFor(req: { id: string; purpose: string; blockId: string | null }, payeeHandle: string): Promise<LiveItem | null> {
  const page = `/${payeeHandle}`;
  if (req.purpose === "shop_item") {
    const [o] = await db.select({ id: shopOrders.id }).from(shopOrders).where(eq(shopOrders.paymentRequestId, req.id));
    return o ? { href: `/shop-orders/${o.id}`, label: "Follow your order" } : null;
  }
  if (req.purpose === "unlock" && req.blockId) return { href: `${page}/unlock?b=${req.blockId}`, label: "Open what you unlocked" };
  if (req.purpose === "membership" && req.blockId) return { href: `${page}/club?b=${req.blockId}`, label: "See your club" };
  if (req.purpose === "metered" && req.blockId) return { href: `${page}/listen?b=${req.blockId}`, label: "Keep listening" };
  if (req.purpose === "invoice") {
    const [i] = await db.select({ slug: invoices.slug }).from(invoices).where(eq(invoices.paymentRequestId, req.id));
    return i ? { href: `/bill/${i.slug}`, label: "See the bill" } : null;
  }
  const [a] = await db.select({ id: asks.id }).from(asks).where(eq(asks.paymentRequestId, req.id));
  if (a) return { href: `/asks/${a.id}`, label: "See your question" };
  const [c] = await db.select({ id: campaignParticipants.campaignId }).from(campaignParticipants).where(eq(campaignParticipants.paymentRequestId, req.id));
  return c ? { href: `${page}/order/${c.id}`, label: "See the order" } : null;
}
