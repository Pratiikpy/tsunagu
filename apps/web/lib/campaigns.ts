import "server-only";
import { and, asc, count, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { assetOf, type AssetId, type CampaignState, statementTarget } from "@tsunagu/core";
import { auditLog, blocks, campaignParticipants, campaigns, paymentRequests, users } from "@tsunagu/db";
import { db, log, payments } from "./server";

/** Everything a fan needs to see a group order and to build their pledge (ADR-5). */
export interface CampaignView {
  id: string;
  kind: "group_order" | "goal" | "ask";
  /** Goal only: the amount to reach and the amount held so far (shannons, decimal). */
  targetAmount: string | null;
  heldAmount: string;
  blockId: string;
  creatorId: string;
  handle: string;
  creatorName: string;
  title: string;
  description: string;
  /** What the order is paid in, as the creator set it when publishing. */
  assetId: AssetId;
  unitPrice: string;
  target: number;
  /** People whose money is held (or already settled). */
  joined: number;
  /**
   * People whose money was ever held in it, including any given back since: what a closed order
   * counts as joined when it closed (QA area D, M-3: it read "0 of 4" after two had joined).
   */
  everHeld: number;
  deadline: string;
  status: CampaignState;
  terms: { statement: { campaign_id: string; target: number; deadline_ms: number }; oracle_pubkey: string; oracle_nonce: string; creator_pubkey: string };
}

export async function campaignView(id: string): Promise<CampaignView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [c] = await db.select({ c: campaigns, b: blocks, u: users }).from(campaigns)
    .innerJoin(blocks, eq(campaigns.blockId, blocks.id)).innerJoin(users, eq(blocks.userId, users.id))
    .where(eq(campaigns.id, id));
  // A question is a one-person hold; its statement's target is 1.
  const target = c?.c.kind === "goal" ? c.c.targetAmount : c?.c.kind === "ask" ? 1 : c?.c.targetCount;
  if (!c || !c.c.oraclePubkey || !c.c.oracleNonce || !c.c.creatorPledgeKey || target === null || target === undefined || !c.c.unitPriceMinor || !c.u.handle) return null;
  const counted = await db.select({ assetId: paymentRequests.assetId, gross: sql<string>`${paymentRequests.assetAmount} + ${paymentRequests.platformFee}`, units: campaignParticipants.quantity }).from(campaignParticipants)
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaignParticipants.campaignId, id), inArray(campaignParticipants.status, ["held", "paid"])));
  // Places are units: one joiner may hold several (ADR-192).
  const n = { n: counted.reduce((s, r) => s + r.units, 0) };
  const [ever] = await db.select({ n: sql<number>`coalesce(sum(${campaignParticipants.quantity}), 0)::int` }).from(campaignParticipants)
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaignParticipants.campaignId, id), isNotNull(paymentRequests.heldAt)));
  // One order is paid in one asset, the block's; total only that asset so two are never added.
  const assetId = assetOf(c.b.currency);
  const heldAmount = counted.filter((r) => assetOf(r.assetId) === assetId).reduce((s, r) => s + BigInt(r.gross), 0n);
  const config = c.b.config as { description?: string };
  return {
    id: c.c.id, kind: c.c.kind, targetAmount: c.c.targetAmount?.toString() ?? null, heldAmount: heldAmount.toString(), blockId: c.b.id, creatorId: c.u.id, handle: c.u.handle, creatorName: c.u.displayName || c.u.handle,
    title: c.b.title, description: config.description ?? "", assetId, unitPrice: c.c.unitPriceMinor.toString(), target: c.c.kind === "ask" ? 1 : c.c.targetCount ?? 0,
    joined: n?.n ?? 0, everHeld: Math.max(n?.n ?? 0, ever?.n ?? 0), deadline: c.c.deadlineAt.toISOString(), status: c.c.status,
    terms: {
      statement: { campaign_id: c.c.id, target: statementTarget(target), deadline_ms: c.c.deadlineAt.getTime() },
      oracle_pubkey: c.c.oraclePubkey, oracle_nonce: c.c.oracleNonce, creator_pubkey: c.c.creatorPledgeKey,
    },
  };
}

/** A creator's group orders that are still running, for her page and her home. */
export async function liveCampaignIds(creatorId: string): Promise<string[]> {
  const rows = await db.select({ id: campaigns.id }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(eq(blocks.userId, creatorId), eq(blocks.status, "live"), inArray(campaigns.status, ["open", "filled", "settling", "partial", "closing"])));
  return rows.map((r) => r.id);
}

/** Held payments of a campaign with their pledges, for the creator's pocket to settle or cancel. */
export async function heldPledges(campaignId: string) {
  return db.select({ paymentHash: paymentRequests.paymentHash, pledge: campaignParticipants.pledge, participantId: campaignParticipants.id })
    .from(campaignParticipants).innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaignParticipants.campaignId, campaignId), eq(paymentRequests.status, "held")));
}

/** Who joined, newest first, with the hub-read state of each payment. */
export async function joiners(campaignId: string) {
  const rows = await db.select({ handle: users.handle, name: users.displayName, status: campaignParticipants.status, at: campaignParticipants.createdAt, blamed: campaignParticipants.blame,
    amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, request: paymentRequests.status })
    .from(campaignParticipants).leftJoin(users, eq(campaignParticipants.payerUserId, users.id))
    .leftJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(eq(campaignParticipants.campaignId, campaignId)).orderBy(desc(campaignParticipants.createdAt));
  // What each one holds or paid: their own share in a goal, the unit price in a group order.
  return rows.map((r) => ({ name: r.name || r.handle || "Someone", status: r.status, at: r.at.toISOString(), blamed: r.blamed !== null,
    amount: r.amount === null || r.fee === null ? null : (r.amount + r.fee).toString(),
    // Paid while the creator was away: the money waits at the hub until she accepts it.
    waiting: r.request === "waiting" }));
}

const LIVE_PLACE = new Set(["joining", "held", "paid"]);

/**
 * This person's place in an order, if they joined: their status and their bead number. A join that
 * failed can be tried again, so a live place (joining, held or paid) counts first; otherwise their
 * latest try. The bead number counts live places only, in the order they joined.
 */
export async function myPlace(campaignId: string, userId: string): Promise<{ status: string; position: number; amount: string | null } | null> {
  const rows = await db.select({ payer: campaignParticipants.payerUserId, status: campaignParticipants.status, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee })
    .from(campaignParticipants).leftJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(eq(campaignParticipants.campaignId, campaignId)).orderBy(asc(campaignParticipants.createdAt));
  const mine = rows.filter((r) => r.payer === userId);
  const row = mine.find((r) => LIVE_PLACE.has(r.status)) ?? mine.at(-1);
  if (!row) return null;
  const live = rows.filter((r) => LIVE_PLACE.has(r.status));
  const position = live.indexOf(row) + 1;
  // What they hold or paid: their own share in a goal (QA area D, D-3), the price in an order.
  const amount = row.amount === null || row.fee === null ? null : (row.amount + row.fee).toString();
  return { status: row.status, position: position > 0 ? position : live.length + 1, amount };
}

/** Why and when a group order or goal stopped taking joins (F_Expired), read from its record. */
export interface ClosedFacts {
  reason: "filled" | "unfilled" | "closed_early";
  closedAt: string;
  /** Held money is still on its way back to the people who joined (not every hold is cancelled yet). */
  returning: boolean;
  /**
   * While it is on its way back: the latest moment every hold returns by itself, from the hub's own
   * record of each hold (ADR-202); sooner as soon as the creator opens Tsunagu. Null when not known.
   */
  returnsBy: string | null;
}

/** The latest return-by time among an order's holds still on their way back (ADR-202), or null. */
async function latestReturnBy(campaignId: string): Promise<string | null> {
  const [r] = await db.select({ at: sql<string | null>`max(${paymentRequests.lockExpiresAt})` }).from(campaignParticipants)
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaignParticipants.campaignId, campaignId), inArray(paymentRequests.status, ["held", "waiting"])));
  return r?.at ? new Date(r.at).toISOString() : null;
}

export async function closedFacts(view: CampaignView): Promise<ClosedFacts> {
  const [c] = await db.select({ closedReason: campaigns.closedReason, confirmedAt: campaigns.confirmedAt, updatedAt: campaigns.updatedAt }).from(campaigns).where(eq(campaigns.id, view.id));
  if (view.status === "settling" || view.status === "partial" || view.status === "complete") {
    return { reason: "filled", closedAt: (c?.confirmedAt ?? new Date(view.deadline)).toISOString(), returning: false, returnsBy: null };
  }
  const returning = view.status !== "refunded";
  const returnsBy = returning ? await latestReturnBy(view.id) : null;
  if (c?.closedReason && c.closedReason !== "deadline") {
    // When it was closed: the reconciler's record of the move to closing, made by the close call itself.
    const [moved] = await db.select({ at: auditLog.createdAt }).from(auditLog)
      .where(and(eq(auditLog.subject, `campaign:${view.id}`), eq(auditLog.action, "campaign_status"), sql`${auditLog.after}->>'status' = 'closing'`))
      .orderBy(asc(auditLog.createdAt)).limit(1);
    return { reason: "closed_early", closedAt: (moved?.at ?? c.updatedAt).toISOString(), returning, returnsBy };
  }
  return { reason: "unfilled", closedAt: view.deadline, returning, returnsBy };
}

/** The creator's other group orders and goals still taking joins, soonest to close first. */
export async function otherOpenCampaigns(creatorId: string, exceptId: string): Promise<CampaignView[]> {
  const views = await Promise.all((await liveCampaignIds(creatorId)).filter((id) => id !== exceptId).map((id) => campaignView(id)));
  const now = Date.now();
  return views.filter((v): v is CampaignView => v !== null && v.kind !== "ask" && (v.status === "open" || v.status === "filled") && Date.parse(v.deadline) > now)
    .sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline));
}

/** A fan's money waiting in group orders (F_HeldList): what each waits for and when it returns. */
/**
 * A join's payment starts within seconds of the join (the fan's pocket pays right after the server
 * makes the creator's invoice). One still unsent after this was cut off: the tab closed, or the
 * connection dropped, between the two.
 */
export const DEAD_JOIN_MS = 60_000;

/**
 * Give up joins whose payment never left the fan's pocket, so the fan sees "that didn't go through"
 * with Try again instead of "set aside" for ever, and the place opens for someone else (QA area D,
 * D-2). Each is given up only after the hub confirms nothing is on its way and the creator's
 * invoice is cancelled, so a late payment can never be held for a place that is gone
 * (payments.abandonUnpaid). Joins the hub can't read now keep their place until the next look.
 */
export async function releaseDeadJoins(where: { campaignId: string } | { payerUserId: string }): Promise<void> {
  const rows = await db.select({ id: paymentRequests.id }).from(campaignParticipants)
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(
      "campaignId" in where ? eq(campaignParticipants.campaignId, where.campaignId) : eq(campaignParticipants.payerUserId, where.payerUserId),
      eq(campaignParticipants.status, "joining"), eq(paymentRequests.status, "open"),
      sql`${paymentRequests.createdAt} < ${new Date(Date.now() - DEAD_JOIN_MS)}`,
    ))
    .limit(20);
  for (const r of rows) await payments.abandonUnpaid(r.id).catch(log.failed("dead_join_release_failed", { requestId: r.id }));
}

export async function heldForFan(userId: string) {
  const rows = await db.select({
    campaignId: campaigns.id, kind: campaigns.kind, title: blocks.title, handle: users.handle, target: campaigns.targetCount, deadline: campaigns.deadlineAt,
    campaignStatus: campaigns.status, returnsBy: paymentRequests.lockExpiresAt,
    asset: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, status: paymentRequests.status,
  }).from(campaignParticipants)
    .innerJoin(campaigns, eq(campaignParticipants.campaignId, campaigns.id))
    .innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .innerJoin(users, eq(blocks.userId, users.id))
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaignParticipants.payerUserId, userId), inArray(paymentRequests.status, ["open", "waiting", "held"])))
    .orderBy(asc(campaigns.deadlineAt));
  // Places taken in each of these orders, in one read rather than one per order.
  const ids = [...new Set(rows.map((r) => r.campaignId))];
  const counts = ids.length ? await db.select({ id: campaignParticipants.campaignId, n: count() }).from(campaignParticipants)
    .where(and(inArray(campaignParticipants.campaignId, ids), inArray(campaignParticipants.status, ["held", "paid"]))).groupBy(campaignParticipants.campaignId) : [];
  const joined = new Map(counts.map((c) => [c.id, c.n]));
  return rows.map((r) => ({ campaignId: r.campaignId, kind: r.kind, title: r.title, handle: r.handle ?? "", target: r.target ?? 0, joined: joined.get(r.campaignId) ?? 0,
    deadline: r.deadline.toISOString(), paid: (r.amount + r.fee).toString(), assetId: assetOf(r.asset), status: r.status,
    // Closed without going ahead: the money waits for the creator's pocket to give it back, or returns
    // by itself at the hold's lock time, read from the hub (ADR-202). Null while the order runs, or unknown.
    closed: r.campaignStatus === "closing", returnsBy: r.campaignStatus === "closing" ? r.returnsBy?.toISOString() ?? null : null }));
}
