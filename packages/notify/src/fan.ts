import { aliasedTable, and, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { formatAmount } from "@tsunagu/core";
import { activity, asks, blocks, campaignParticipants, campaigns, joinDetails, memberships, paymentRequests, refunds, shopOrders, users, type schema } from "@tsunagu/db";

type Db = NodePgDatabase<typeof schema>;

/** The pushes a payer gets about their own money (ADR-174). Group "yours". */
export const FAN_KINDS = ["order.charged", "order.returned", "request.declined", "shop.sent", "order.shipped", "membership.ended", "refund.arrived"] as const;
export type FanKind = (typeof FAN_KINDS)[number];

export interface FanDue {
  readonly userId: string;
  readonly kind: FanKind;
  readonly subject: string;
  readonly message: { readonly title: string; readonly body: string; readonly url: string; readonly tag: string };
}

const nameOf = (u: { handle: string | null; displayName: string | null }) => u.displayName || u.handle || "The creator";

/**
 * Everything that happened to a payer's money since `since`: an order they joined filled and took
 * their payment, an order or goal ended and their hold went back, a request was declined, a shop
 * order was marked sent, a club month ended without renewing, a refund landed in their pocket.
 * Read from the rows that record each outcome, never from a guess.
 */
export async function fanDue(db: Db, now: Date, since: Date): Promise<FanDue[]> {
  const creator = aliasedTable(users, "fan_creator");
  const out: FanDue[] = [];

  // Joined an order or backed a goal: it filled and the creator took the held payment.
  const parts = await db.select({ id: campaignParticipants.id, payer: campaignParticipants.payerUserId, status: campaignParticipants.status, kind: campaigns.kind,
    campaignId: campaigns.id, title: blocks.title, handle: creator.handle, displayName: creator.displayName, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee,
    asset: paymentRequests.assetId, heldAt: paymentRequests.heldAt })
    .from(campaignParticipants).innerJoin(campaigns, eq(campaignParticipants.campaignId, campaigns.id)).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id)).leftJoin(creator, eq(creator.id, blocks.userId))
    .where(and(inArray(campaigns.kind, ["group_order", "goal"]), inArray(campaignParticipants.status, ["paid", "refunded"]), gt(campaignParticipants.updatedAt, since), isNotNull(campaignParticipants.payerUserId)));
  for (const p of parts) {
    const paid = formatAmount(p.amount + p.fee, p.asset === "rusd" ? "rusd" : p.asset === "wbtc" ? "wbtc" : "ckb");
    const what = p.title.trim() || (p.kind === "goal" ? "the goal" : "the group order");
    const url = `/${p.handle ?? ""}/order/${p.campaignId}`;
    if (p.status === "paid") {
      out.push({ userId: p.payer as string, kind: "order.charged", subject: p.id,
        message: { title: p.kind === "goal" ? `${what} reached its goal` : `${what} filled`, body: `${nameOf(p)} took your ${paid}. It's on its way to happen.`, url, tag: `order-${p.campaignId}` } });
    } else if (p.heldAt) {
      // Only money that was really held is "returned"; a join that never got that far was never taken.
      out.push({ userId: p.payer as string, kind: "order.returned", subject: p.id,
        message: { title: `${what} didn't go ahead`, body: `Your ${paid} is yours again. Open your pocket to finish getting it back.`, url: "/pocket", tag: `order-${p.campaignId}` } });
    }
  }

  // A request the creator said no to: the hold goes back.
  const declined = await db.select({ id: asks.id, asker: asks.payerUserId, kind: asks.kind, handle: creator.handle, displayName: creator.displayName })
    .from(asks).innerJoin(blocks, eq(asks.blockId, blocks.id)).leftJoin(creator, eq(creator.id, blocks.userId))
    .where(and(isNotNull(asks.declinedAt), gt(asks.declinedAt, since), isNotNull(asks.payerUserId)));
  for (const d of declined) {
    const what = d.kind === "booking" ? "booking" : d.kind === "commission" ? "commission" : "question";
    out.push({ userId: d.asker as string, kind: "request.declined", subject: d.id,
      message: { title: `${nameOf(d)} can't take your ${what}`, body: "Your held money goes back to you. Open your pocket to finish it.", url: `/asks/${d.id}`, tag: `ask-${d.id}` } });
  }

  // A shop order was marked sent.
  const sent = await db.select({ id: shopOrders.id, buyer: shopOrders.buyerUserId, note: shopOrders.sentNote, title: blocks.title, handle: creator.handle, displayName: creator.displayName })
    .from(shopOrders).innerJoin(blocks, eq(shopOrders.blockId, blocks.id)).leftJoin(creator, eq(creator.id, blocks.userId))
    .where(and(isNotNull(shopOrders.sentAt), gt(shopOrders.sentAt, since), isNotNull(shopOrders.buyerUserId)));
  for (const s of sent) {
    out.push({ userId: s.buyer as string, kind: "shop.sent", subject: s.id,
      message: { title: `${nameOf(s)} sent ${s.title.trim() || "your order"}`, body: s.note?.trim() ? s.note.trim().slice(0, 120) : "Confirm it in Tsunagu when it arrives.", url: `/shop-orders/${s.id}`, tag: `shop-${s.id}` } });
  }

  // A group order she joined was marked sent by the organizer (ADR-172).
  const shipped = await db.select({ id: joinDetails.participantId, payer: campaignParticipants.payerUserId, note: joinDetails.shipNote, campaignId: campaigns.id, title: blocks.title, handle: creator.handle, displayName: creator.displayName })
    .from(joinDetails).innerJoin(campaignParticipants, eq(campaignParticipants.id, joinDetails.participantId)).innerJoin(campaigns, eq(campaigns.id, campaignParticipants.campaignId))
    .innerJoin(blocks, eq(blocks.id, campaigns.blockId)).leftJoin(creator, eq(creator.id, blocks.userId))
    .where(and(isNotNull(joinDetails.shippedAt), gt(joinDetails.shippedAt, since), isNotNull(campaignParticipants.payerUserId)));
  for (const s of shipped) {
    out.push({ userId: s.payer as string, kind: "order.shipped", subject: s.id,
      message: { title: `${nameOf(s)} sent ${s.title.trim() || "your group order"}`, body: s.note?.trim() ? s.note.trim().slice(0, 120) : "Tap I got it when it arrives.", url: `/${s.handle ?? ""}/order/${s.campaignId}`, tag: `order-${s.campaignId}` } });
  }

  // A club month ended and was not renewed (stopped, or the renewal not approved in time).
  const ended = await db.select({ id: memberships.id, member: memberships.memberUserId, end: memberships.currentPeriodEnd, title: blocks.title, handle: creator.handle, displayName: creator.displayName })
    .from(memberships).innerJoin(blocks, eq(memberships.blockId, blocks.id)).leftJoin(creator, eq(creator.id, blocks.userId))
    .where(and(isNotNull(memberships.currentPeriodEnd), gt(memberships.currentPeriodEnd, since), lt(memberships.currentPeriodEnd, now)));
  for (const m of ended) {
    const end = m.end as Date;
    out.push({ userId: m.member, kind: "membership.ended", subject: `${m.id}:${end.toISOString()}`,
      message: { title: `${m.title.trim() || "Your club"} has ended`, body: `Your paid month with ${nameOf(m)} is over. Join again any time.`, url: `/${m.handle ?? ""}/club`, tag: `club-${m.id}` } });
  }

  // A refund reached the payer's pocket.
  const back = await db.select({ id: refunds.id, payer: refunds.payerUserId, amount: refunds.assetAmount, asset: refunds.assetId, reason: refunds.reason, source: refunds.sourceRequestId, handle: creator.handle, displayName: creator.displayName })
    .from(refunds).leftJoin(creator, eq(creator.id, refunds.creatorUserId))
    .where(and(eq(refunds.status, "paid"), isNotNull(refunds.paidAt), gt(refunds.paidAt, since)));
  for (const r of back) {
    const amt = formatAmount(r.amount, r.asset === "rusd" ? "rusd" : r.asset === "wbtc" ? "wbtc" : "ckb");
    out.push({ userId: r.payer, kind: "refund.arrived", subject: r.id,
      message: { title: `${nameOf(r)} refunded you ${amt}`, body: r.reason ? `"${r.reason}"` : "It's back in your pocket.", url: "/purchases", tag: `refund-${r.id}` } });
  }
  return out;
}

/**
 * Keep a record of every notification in the person's own activity list, whether or not a device
 * took the push (muted, no device, quiet hours): the list is where they look later (ADR-174).
 */
export async function recordActivity(db: Db, due: ReadonlyArray<{ userId: string; kind: string; subject: string; message: { title: string; body: string; url: string } }>): Promise<number> {
  const rows = due.filter((d) => d.kind !== "test").map((d) => ({ userId: d.userId, kind: d.kind, subject: d.subject, title: d.message.title.slice(0, 200), body: d.message.body.slice(0, 400), url: d.message.url }));
  if (!rows.length) return 0;
  const written = await db.insert(activity).values(rows).onConflictDoNothing().returning({ id: activity.id });
  return written.length;
}

/** A person's activity, newest first, and how many are unread. */
export async function activityFor(db: Db, userId: string, limit = 50): Promise<{ items: Array<typeof activity.$inferSelect>; unread: number }> {
  const items = await db.select().from(activity).where(eq(activity.userId, userId)).orderBy(sql`${activity.createdAt} desc`).limit(limit);
  const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(activity).where(and(eq(activity.userId, userId), isNull(activity.readAt)));
  return { items, unread: n?.n ?? 0 };
}

/** Mark everything read up to now. */
export async function markActivityRead(db: Db, userId: string): Promise<void> {
  await db.update(activity).set({ readAt: new Date() }).where(and(eq(activity.userId, userId), or(isNull(activity.readAt))));
}
