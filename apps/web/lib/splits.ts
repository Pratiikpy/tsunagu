import "server-only";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { assetOf, type AssetId } from "@tsunagu/core";
import { blocks, paymentRequests, splitPayouts, splitRules, users } from "@tsunagu/db";
import { db } from "./server";

/** A recipient by handle (what the split editor types) and by the name their page shows. */
export interface SplitSetup { recipients: Array<{ handle: string; name: string; percent: number }>; blockIds: string[] }

/** The creator's split: who shares, and on which blocks. One set of shares, applied to chosen blocks. */
export async function currentSplit(userId: string): Promise<SplitSetup> {
  const rules = await db.select({ blockId: splitRules.blockId, recipients: splitRules.recipients }).from(splitRules)
    .where(and(eq(splitRules.userId, userId), isNotNull(splitRules.blockId)));
  const first = rules[0]?.recipients ?? [];
  const people = first.length ? await db.select({ id: users.id, handle: users.handle, name: users.displayName }).from(users).where(inArray(users.id, first.map((r) => r.user_id))) : [];
  const byId = new Map(people.map((p) => [p.id, { handle: p.handle ?? "", name: p.name || p.handle || "" }]));
  return {
    recipients: first.map((r) => ({ handle: byId.get(r.user_id)?.handle ?? "", name: byId.get(r.user_id)?.name ?? "", percent: r.basis_points / 100 })),
    blockIds: rules.map((r) => r.blockId as string),
  };
}

export interface PayoutView { id: string; handle: string; name: string; basisPoints: number; amount: string; /** What `amount` is in: the asset of the payment that was split. */ assetId: AssetId; status: "pending" | "paid" | "failed"; inFlight: boolean }

/** The shares of one source payment, for its split receipt. */
export async function payoutsFor(sourceRequestId: string): Promise<PayoutView[]> {
  const source = alias(paymentRequests, "split_source");
  const rows = await db.select({ p: splitPayouts, handle: users.handle, name: users.displayName, req: paymentRequests.status, sourceAsset: source.assetId })
    .from(splitPayouts).innerJoin(users, eq(splitPayouts.recipientUserId, users.id))
    .innerJoin(source, eq(splitPayouts.sourceRequestId, source.id))
    .leftJoin(paymentRequests, eq(splitPayouts.paymentRequestId, paymentRequests.id))
    .where(eq(splitPayouts.sourceRequestId, sourceRequestId)).orderBy(asc(splitPayouts.createdAt));
  return rows.map((r) => ({
    id: r.p.id, handle: r.handle ?? "", name: r.name || r.handle || "", basisPoints: r.p.basisPoints, amount: r.p.assetAmount.toString(), assetId: assetOf(r.sourceAsset),
    status: r.p.status, inFlight: Boolean(r.req && ["open", "waiting", "held"].includes(r.req)),
  }));
}

/** Shares the owner's pocket still has to send. */
export async function pendingPayouts(ownerId: string): Promise<string[]> {
  const rows = await db.select({ id: splitPayouts.id }).from(splitPayouts)
    .innerJoin(paymentRequests, eq(splitPayouts.sourceRequestId, paymentRequests.id))
    // A sale the creator refunded in full owes no shares any more (ADR-170).
    .where(and(eq(paymentRequests.payeeUserId, ownerId), eq(paymentRequests.status, "paid"), eq(splitPayouts.status, "pending")))
    .orderBy(asc(splitPayouts.createdAt)).limit(20);
  return rows.map((r) => r.id);
}

export async function ownerBlocks(userId: string) {
  return db.select({ id: blocks.id, title: blocks.title, type: blocks.type }).from(blocks)
    .where(and(eq(blocks.userId, userId), inArray(blocks.status, ["live", "hidden", "draft"]), inArray(blocks.type, ["tip", "shop_item", "unlock", "group_order", "goal", "ask", "membership", "api_access"])))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
}
