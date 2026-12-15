import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { joinSetupFromConfig, type JoinInput, type JoinSetup, type TrackRecordFacts } from "@tsunagu/core";
import { blocks, campaignParticipants, campaigns, joinDetails, paymentRequests, users } from "@tsunagu/db";
import { db } from "./server";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The organizer's joining setup for one order (ADR-192). */
export async function joinSetupOf(campaignId: string): Promise<JoinSetup> {
  const [row] = await db.select({ config: blocks.config }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id)).where(eq(campaigns.id, campaignId));
  return joinSetupFromConfig(row?.config);
}

/** Record what the joiner told the organizer, in the same transaction as their place. */
export async function saveJoinDetails(tx: Tx, participantId: string, input: JoinInput): Promise<void> {
  if (!input.option && !input.contact) return;
  await tx.insert(joinDetails).values({ participantId, option: input.option, contact: input.contact }).onConflictDoNothing();
}

/** Units held by one order's live places (each place may hold several, ADR-192). */
export const unitsOf = sql<number>`coalesce(sum(${campaignParticipants.quantity}), 0)::int`;

export interface JoinerRow {
  participantId: string; name: string; handle: string | null; quantity: number; option: string | null; contact: string | null;
  /** Participant state: joining, held, paid, refunded, failed. */
  status: string; joinedAt: string; amount: string | null; assetId: string | null;
  shippedAt: string | null; shipNote: string | null; receivedAt: string | null; releasedAt: string | null;
  /** The hold's payment hash: the creator's pocket cancels it to let this joiner go. */
  paymentHash: string | null;
  /** Their hold couldn't be taken at charging, so their money went back to them. */
  blamed: boolean;
}

/** Every joiner of an order with their choice, contact and delivery state, oldest first. For the organizer only. */
export async function joinersWithDetails(campaignId: string): Promise<JoinerRow[]> {
  const rows = await db.select({ p: campaignParticipants, d: joinDetails, handle: users.handle, name: users.displayName, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee,
    asset: paymentRequests.assetId, hash: paymentRequests.paymentHash })
    .from(campaignParticipants).leftJoin(joinDetails, eq(joinDetails.participantId, campaignParticipants.id)).leftJoin(users, eq(users.id, campaignParticipants.payerUserId))
    .leftJoin(paymentRequests, eq(paymentRequests.id, campaignParticipants.paymentRequestId))
    .where(eq(campaignParticipants.campaignId, campaignId)).orderBy(asc(campaignParticipants.createdAt));
  return rows.map((r) => ({
    participantId: r.p.id, name: r.name || r.handle || "Someone", handle: r.handle, quantity: r.p.quantity, option: r.d?.option ?? null, contact: r.d?.contact ?? null,
    status: r.p.status, joinedAt: r.p.createdAt.toISOString(), amount: r.amount === null || r.fee === null ? null : (r.amount + r.fee).toString(), assetId: r.asset,
    shippedAt: r.d?.shippedAt?.toISOString() ?? null, shipNote: r.d?.shipNote ?? null, receivedAt: r.d?.receivedAt?.toISOString() ?? null, releasedAt: r.d?.releasedAt?.toISOString() ?? null,
    paymentHash: r.hash, blamed: r.p.blame !== null,
  }));
}

/** One joiner's own place and details in an order, for their "I got it" step. */
export async function myJoinDetails(campaignId: string, userId: string) {
  const [r] = await db.select({ p: campaignParticipants, d: joinDetails }).from(campaignParticipants).leftJoin(joinDetails, eq(joinDetails.participantId, campaignParticipants.id))
    .where(and(eq(campaignParticipants.campaignId, campaignId), eq(campaignParticipants.payerUserId, userId), inArray(campaignParticipants.status, ["joining", "held", "paid"])));
  return r ? { participantId: r.p.id, quantity: r.p.quantity, status: r.p.status, option: r.d?.option ?? null, shippedAt: r.d?.shippedAt?.toISOString() ?? null, shipNote: r.d?.shipNote ?? null,
    receivedAt: r.d?.receivedAt?.toISOString() ?? null } : null;
}

/**
 * An organizer's public record (ADR-192), counted from rows only: group orders and goals that were
 * collected, ones that ended with everyone's money returned, and in the collected ones how many
 * places she marked shipped and how many joiners confirmed they received.
 */
export async function trackRecord(creatorId: string): Promise<TrackRecordFacts> {
  const ended = await db.select({ status: campaigns.status, n: sql<number>`count(*)::int` }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(eq(blocks.userId, creatorId), inArray(campaigns.kind, ["group_order", "goal"]), inArray(campaigns.status, ["complete", "partial", "refunded"])))
    .groupBy(campaigns.status);
  const filled = ended.filter((e) => e.status === "complete" || e.status === "partial").reduce((s, e) => s + e.n, 0);
  const returned = ended.filter((e) => e.status === "refunded").reduce((s, e) => s + e.n, 0);
  const [d] = await db.select({
    places: sql<number>`count(*)::int`,
    shipped: sql<number>`count(${joinDetails.shippedAt})::int`,
    confirmed: sql<number>`count(${joinDetails.receivedAt})::int`,
  }).from(campaignParticipants).innerJoin(campaigns, eq(campaignParticipants.campaignId, campaigns.id)).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .leftJoin(joinDetails, eq(joinDetails.participantId, campaignParticipants.id))
    .where(and(eq(blocks.userId, creatorId), eq(campaigns.kind, "group_order"), inArray(campaigns.status, ["complete", "partial"]), eq(campaignParticipants.status, "paid")));
  return { filled, returned, places: d?.places ?? 0, shipped: d?.shipped ?? 0, confirmed: d?.confirmed ?? 0 };
}

/** Joiners in a filled order still waiting to be marked shipped, for the organizer's reminder. */
export async function unshipped(campaignId: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(campaignParticipants).leftJoin(joinDetails, eq(joinDetails.participantId, campaignParticipants.id))
    .where(and(eq(campaignParticipants.campaignId, campaignId), eq(campaignParticipants.status, "paid"), sql`${joinDetails.shippedAt} is null`));
  return r?.n ?? 0;
}

