import "server-only";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { assetOf, type AssetId, type CampaignState } from "@tsunagu/core";
import { blocks, campaignParticipants, campaigns, paymentRequests, users } from "@tsunagu/db";
import { db } from "./server";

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
  const counted = await db.select({ assetId: paymentRequests.assetId, gross: sql<string>`${paymentRequests.assetAmount} + ${paymentRequests.platformFee}` }).from(campaignParticipants)
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaignParticipants.campaignId, id), inArray(campaignParticipants.status, ["held", "paid"])));
  const n = { n: counted.length };
  // One order is paid in one asset, the block's; total only that asset so two are never added.
  const assetId = assetOf(c.b.currency);
  const heldAmount = counted.filter((r) => assetOf(r.assetId) === assetId).reduce((s, r) => s + BigInt(r.gross), 0n);
  const config = c.b.config as { description?: string };
  return {
    id: c.c.id, kind: c.c.kind, targetAmount: c.c.targetAmount?.toString() ?? null, heldAmount: heldAmount.toString(), blockId: c.b.id, creatorId: c.u.id, handle: c.u.handle, creatorName: c.u.displayName || c.u.handle,
    title: c.b.title, description: config.description ?? "", assetId, unitPrice: c.c.unitPriceMinor.toString(), target: c.c.kind === "ask" ? 1 : c.c.targetCount ?? 0,
    joined: n?.n ?? 0, deadline: c.c.deadlineAt.toISOString(), status: c.c.status,
    terms: {
      statement: { campaign_id: c.c.id, target: Number(target), deadline_ms: c.c.deadlineAt.getTime() },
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
    amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee })
    .from(campaignParticipants).leftJoin(users, eq(campaignParticipants.payerUserId, users.id))
    .leftJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(eq(campaignParticipants.campaignId, campaignId)).orderBy(desc(campaignParticipants.createdAt));
  // What each one holds or paid: their own share in a goal, the unit price in a group order.
  return rows.map((r) => ({ name: r.name || r.handle || "Someone", status: r.status, at: r.at.toISOString(), blamed: r.blamed !== null,
    amount: r.amount === null || r.fee === null ? null : (r.amount + r.fee).toString() }));
}

/** This person's place in an order, if they joined: their status and their bead number. */
export async function myPlace(campaignId: string, userId: string): Promise<{ status: string; position: number } | null> {
  const rows = await db.select({ payer: campaignParticipants.payerUserId, status: campaignParticipants.status }).from(campaignParticipants)
    .where(eq(campaignParticipants.campaignId, campaignId)).orderBy(asc(campaignParticipants.createdAt));
  const i = rows.findIndex((r) => r.payer === userId);
  const row = rows[i];
  return row ? { status: row.status, position: i + 1 } : null;
}

/** A fan's money waiting in group orders (F_HeldList): what each waits for and when it returns. */
export async function heldForFan(userId: string) {
  const rows = await db.select({
    campaignId: campaigns.id, title: blocks.title, handle: users.handle, target: campaigns.targetCount, deadline: campaigns.deadlineAt,
    asset: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, status: paymentRequests.status,
  }).from(campaignParticipants)
    .innerJoin(campaigns, eq(campaignParticipants.campaignId, campaigns.id))
    .innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .innerJoin(users, eq(blocks.userId, users.id))
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaignParticipants.payerUserId, userId), inArray(paymentRequests.status, ["open", "waiting", "held"])))
    .orderBy(asc(campaigns.deadlineAt));
  const out = [];
  for (const r of rows) {
    const [n] = await db.select({ n: count() }).from(campaignParticipants)
      .where(and(eq(campaignParticipants.campaignId, r.campaignId), inArray(campaignParticipants.status, ["held", "paid"])));
    out.push({ campaignId: r.campaignId, title: r.title, handle: r.handle ?? "", target: r.target ?? 0, joined: n?.n ?? 0,
      deadline: r.deadline.toISOString(), paid: (r.amount + r.fee).toString(), assetId: assetOf(r.asset), status: r.status });
  }
  return out;
}
