import "server-only";
import { alias } from "drizzle-orm/pg-core";
import { and, asc, desc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { asEarnings, assetOf, earnedFrom, earningKind, pendingMoney, returnedAmount, sumByAsset, type AssetId, type AssetTotals, type EarningKind, type PendingMoney } from "@tsunagu/core";
import { avatarOf, type Avatar } from "@tsunagu/core";
import { blocks, campaignParticipants, campaigns, messages, paymentRequests, receipts, splitPayouts, users } from "@tsunagu/db";
import { db } from "./server";

/** Payments to a creator that the money screens show, in and waiting (open and failed never reached her). */
const INCOMING = ["paid", "held", "waiting", "refunded"] as const;
type IncomingStatus = (typeof INCOMING)[number];

export interface IncomingRow {
  id: string;
  /** "aiko joined Sticker sheet set": who did what, in words. */
  title: string;
  /** The note that came with it, if any (the creator may read her private notes too). */
  note: string | null;
  kind: EarningKind;
  amount: string;
  asset: AssetId;
  status: IncomingStatus;
  at: string;
  receipt: string | null;
  /** What reached her pocket from this payment (after Tsunagu's fee), before any split shares. */
  received: string;
  /**
   * Split shares on this payment that go to collaborators (sent or still to send), in its asset; null
   * when it wasn't split. For a paid row `amount` is what she kept after them.
   */
  shared: string | null;
}

function sentence(purpose: string, who: string, block: string | null, status: IncomingStatus): string {
  const what = block ? block : null;
  // A question not answered yet was not paid for: its money is held, or went back (QA area F, finding 6).
  if (purpose === "ask" && status !== "paid") return what ? `${who} asked you through ${what}` : `${who} asked you a question`;
  switch (purpose) {
    case "tip": return `${who} sent a tip`;
    case "group_order": return what ? `${who} joined ${what}` : `${who} joined a group order`;
    case "goal": return what ? `${who} backed ${what}` : `${who} backed a goal`;
    case "shop_item": return what ? `${who} bought ${what}` : `${who} bought from your shop`;
    case "unlock": return what ? `${who} unlocked ${what}` : `${who} unlocked a file`;
    case "metered": return what ? `${who} paid for a chapter of ${what}` : `${who} paid for a chapter`;
    case "membership": return what ? `${who} paid for a month of ${what}` : `${who} paid for a month of your club`;
    case "ask": return what ? `${who} paid for ${what}` : `${who} paid for an answer`;
    case "invoice": return `${who} paid a bill`;
    case "api_call": return "An app paid for a request";
    case "split_payout": return `${who} sent your split share`;
    case "refund": return `${who} returned your payment`;
    case "settle_up": return `${who} settled up`;
    default: return `${who} paid you`;
  }
}

/** The newest payments to a creator, with who sent them and for what. */
export async function incomingPayments(userId: string, limit: number): Promise<IncomingRow[]> {
  const payer = alias(users, "payer");
  const shares = sharesBySource();
  const rows = await db.select({
    id: paymentRequests.id, purpose: paymentRequests.purpose, status: paymentRequests.status, asset: paymentRequests.assetId,
    amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, at: paymentRequests.updatedAt, payerHandle: payer.handle, payerName: payer.displayName,
    block: blocks.title, note: messages.body, receipt: receipts.publicSlug, shared: shares.total,
  }).from(paymentRequests)
    .leftJoin(payer, eq(payer.id, paymentRequests.payerUserId))
    .leftJoin(blocks, eq(blocks.id, paymentRequests.blockId))
    .leftJoin(messages, eq(messages.paymentRequestId, paymentRequests.id))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .leftJoin(shares, eq(shares.source, paymentRequests.id))
    // A refund that reached her is her own money coming back, not a payment to her (ADR-190).
    .where(and(eq(paymentRequests.payeeUserId, userId), inArray(paymentRequests.status, [...INCOMING]), ne(paymentRequests.purpose, "refund")))
    .orderBy(desc(paymentRequests.updatedAt)).limit(limit);
  return rows.map((r) => {
    const shared = r.shared && BigInt(r.shared) > 0n ? BigInt(r.shared) : 0n;
    const status = r.status as IncomingStatus;
    return {
      id: r.id,
      title: sentence(r.purpose, r.payerName || r.payerHandle || "Someone", r.block?.trim() || null, status),
      note: r.note?.trim() || null,
      kind: earningKind(r.purpose),
      // Paid: what she kept, so the paid rows add up to "Paid to you" (earnedFrom: less collaborators'
      // shares). Held or waiting: what reaches her once it lands, as "Held for you" and the pocket say.
      // Went back: everything the fan put in.
      amount: (status === "refunded" ? r.amount + r.fee : status === "paid" ? earnedFrom({ purpose: r.purpose, assetId: r.asset, amount: r.amount, sharedOut: shared }) : r.amount).toString(),
      asset: assetOf(r.asset),
      status,
      at: r.at.toISOString(),
      receipt: r.receipt,
      received: r.amount.toString(),
      shared: shared > 0n ? shared.toString() : null,
    };
  });
}

/** Split shares recorded on each payment, by the payment they came from. */
function sharesBySource() {
  return db.select({ source: splitPayouts.sourceRequestId, total: sql<string>`sum(${splitPayouts.assetAmount})`.as("shared_total") })
    .from(splitPayouts).groupBy(splitPayouts.sourceRequestId).as("shares");
}

/** One payment as earned: `amount` is what she kept; `sharedOut` what went (or goes) to collaborators. */
export interface EarningAt { purpose: string; assetId: string; amount: bigint; sharedOut: bigint; at: Date }

/**
 * What a creator earned between two moments (all time when left out), one row per payment: what
 * reached her less the split shares she owes collaborators on it (`earnedFrom` in @tsunagu/core).
 * Home, Money and Stats all read their earnings here. The paid time is the row's last change.
 */
export async function earningsBetween(userId: string, from?: Date, to?: Date): Promise<EarningAt[]> {
  const shares = sharesBySource();
  const rows = await db.select({ purpose: paymentRequests.purpose, assetId: paymentRequests.assetId, amount: paymentRequests.assetAmount, at: paymentRequests.updatedAt,
    sharedOut: sql<string>`coalesce(${shares.total}, 0)::text` })
    .from(paymentRequests).leftJoin(shares, eq(shares.source, paymentRequests.id))
    .where(and(eq(paymentRequests.payeeUserId, userId), eq(paymentRequests.status, "paid"), ne(paymentRequests.purpose, "refund"),
      from ? gte(paymentRequests.updatedAt, from) : undefined, to ? lt(paymentRequests.updatedAt, to) : undefined));
  return asEarnings(rows.map((r) => ({ purpose: r.purpose, assetId: r.assetId, amount: r.amount, at: r.at, sharedOut: BigInt(r.sharedOut) })));
}

export interface WaitingSummary {
  count: number;
  totals: AssetTotals;
  /** Up to three of the people waiting, for the faces on the banner. */
  payers: Array<{ name: string; avatar: Avatar }>;
  /** How many different people are waiting. */
  people: number;
}

/**
 * Payments waiting for the creator to open her pocket (she was away when they were sent). When each
 * goes back is the hub's own deadline for it (lib/waiting.ts), not this record's.
 */
export async function waitingFor(userId: string): Promise<WaitingSummary> {
  const payer = alias(users, "payer");
  const rows = await db.select({ assetId: paymentRequests.assetId, amount: paymentRequests.assetAmount, expiresAt: paymentRequests.expiresAt,
    payerId: paymentRequests.payerUserId, name: payer.displayName, handle: payer.handle, avatar: payer.avatar })
    .from(paymentRequests).leftJoin(payer, eq(payer.id, paymentRequests.payerUserId))
    .where(and(eq(paymentRequests.payeeUserId, userId), eq(paymentRequests.status, "waiting")))
    .orderBy(asc(paymentRequests.expiresAt));
  const seen = new Map<string, { name: string; avatar: Avatar }>();
  for (const r of rows) {
    const key = r.payerId ?? `anon-${seen.size}`;
    if (!seen.has(key)) seen.set(key, { name: r.name || r.handle || "someone", avatar: avatarOf(r.avatar) });
  }
  const people = [...seen.values()];
  return {
    count: rows.length,
    totals: sumByAsset(rows),
    payers: people.slice(0, 3),
    people: people.length,
  };
}

/**
 * Money held for the creator right now in her running orders and open questions: what reaches her
 * once each is done (the figure her pocket shows) and what the fans put in (`pendingMoney`).
 */
export async function heldFor(userId: string): Promise<PendingMoney> {
  const rows = await db.select({ assetId: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee }).from(paymentRequests)
    .where(and(eq(paymentRequests.payeeUserId, userId), eq(paymentRequests.status, "held")));
  return pendingMoney(rows);
}

/**
 * Held money that went back to fans, in full (`returnedAmount`: what they put in, fee included),
 * between two moments or all time (orders that didn't fill, questions not answered), and how many
 * people it went back to. Money and Stats both read it here.
 */
export async function returnedBetween(userId: string, from?: Date, to?: Date): Promise<{ totals: AssetTotals; people: number }> {
  const rows = await db.select({ assetId: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, payer: paymentRequests.payerUserId }).from(paymentRequests)
    .where(and(eq(paymentRequests.payeeUserId, userId), eq(paymentRequests.status, "refunded"), eq(paymentRequests.kind, "hold"),
      from ? gte(paymentRequests.updatedAt, from) : undefined, to ? lt(paymentRequests.updatedAt, to) : undefined));
  return {
    totals: sumByAsset(rows.map((r) => ({ assetId: r.assetId, amount: returnedAmount(r) }))),
    people: new Set(rows.map((r) => r.payer).filter((p): p is string => p !== null)).size,
  };
}

export type OrderPhase = "open" | "full" | "settling" | "paid" | "refunding" | "refunded";

export interface MoneyOrder {
  id: string;
  kind: "group_order" | "goal";
  title: string;
  asset: AssetId;
  unitPrice: string;
  /** People needed (group order) or the amount to reach (goal, in base units). */
  target: number;
  targetAmount: string | null;
  deadline: string;
  /** When it last changed: filled, settled or closed. */
  changedAt: string;
  phase: OrderPhase;
  /** People whose money is held, paid and refunded. */
  held: number;
  paid: number;
  refunded: number;
  /** What fans hold now, what reached the creator (after the 1% fee), and what went back to fans, in the order's asset. */
  heldAmount: string;
  paidAmount: string;
  refundedAmount: string;
}

function phaseOf(status: string): OrderPhase {
  switch (status) {
    case "open": return "open";
    case "filled": return "full";
    case "settling": case "partial": return "settling";
    case "complete": return "paid";
    case "closing": return "refunding";
    default: return "refunded";
  }
}

/** A creator's group orders and goals, running ones first, then the newest finished, each in its own asset. */
export async function moneyOrders(userId: string, limit: number): Promise<{ orders: MoneyOrder[]; total: number }> {
  const rows = await db.select({
    id: campaigns.id, kind: campaigns.kind, status: campaigns.status, deadline: campaigns.deadlineAt, changed: campaigns.updatedAt,
    targetCount: campaigns.targetCount, targetAmount: campaigns.targetAmount, unit: campaigns.unitPriceMinor, title: blocks.title, currency: blocks.currency,
  }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(eq(blocks.userId, userId), inArray(campaigns.kind, ["group_order", "goal"]), inArray(campaigns.status, ["open", "filled", "settling", "partial", "complete", "closing", "refunded"])))
    .orderBy(sql`case when ${campaigns.status} in ('open', 'filled', 'settling', 'partial', 'closing') then 0 else 1 end`, desc(campaigns.updatedAt));
  const shown = rows.slice(0, limit);
  if (shown.length === 0) return { orders: [], total: rows.length };
  const shares = sharesBySource();
  // `net` is what she kept: what reached her less collaborators' split shares, as everywhere else.
  const people = await db.select({ campaignId: campaignParticipants.campaignId, status: campaignParticipants.status,
    n: sql<number>`count(*)::int`, net: sql<string>`coalesce(sum(greatest(${paymentRequests.assetAmount} - coalesce(${shares.total}, 0), 0)), 0)::text`,
    gross: sql<string>`coalesce(sum(${paymentRequests.assetAmount} + ${paymentRequests.platformFee}), 0)::text` })
    .from(campaignParticipants).innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .leftJoin(shares, eq(shares.source, paymentRequests.id))
    .where(inArray(campaignParticipants.campaignId, shown.map((r) => r.id)))
    .groupBy(campaignParticipants.campaignId, campaignParticipants.status);
  const of = (id: string, status: string) => people.find((p) => p.campaignId === id && p.status === status);
  return {
    total: rows.length,
    orders: shown.map((r) => ({
      id: r.id, kind: r.kind as MoneyOrder["kind"], title: r.title, asset: assetOf(r.currency), unitPrice: (r.unit ?? 0n).toString(),
      target: r.targetCount ?? 0, targetAmount: r.targetAmount?.toString() ?? null, deadline: r.deadline.toISOString(), changedAt: r.changed.toISOString(),
      phase: phaseOf(r.status),
      held: of(r.id, "held")?.n ?? 0, paid: of(r.id, "paid")?.n ?? 0, refunded: of(r.id, "refunded")?.n ?? 0,
      heldAmount: of(r.id, "held")?.gross ?? "0", paidAmount: of(r.id, "paid")?.net ?? "0", refundedAmount: of(r.id, "refunded")?.gross ?? "0",
    })),
  };
}
