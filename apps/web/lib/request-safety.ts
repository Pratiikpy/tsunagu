import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { asks, blocks, requestBlocks, requestFeedback, users } from "@tsunagu/db";
import { db } from "./server";

/** Whether this creator has blocked this person from sending her requests (ADR-226). */
export async function isBlockedFromRequests(creatorId: string, askerId: string): Promise<boolean> {
  const [r] = await db.select({ id: requestBlocks.blockedUserId }).from(requestBlocks)
    .where(and(eq(requestBlocks.creatorUserId, creatorId), eq(requestBlocks.blockedUserId, askerId)));
  return Boolean(r);
}

/** The people she blocked, newest first, for her to unblock. */
export async function blockedAskers(creatorId: string): Promise<Array<{ userId: string; name: string; handle: string | null; since: string }>> {
  const rows = await db.select({ id: users.id, handle: users.handle, name: users.displayName, at: requestBlocks.createdAt }).from(requestBlocks)
    .innerJoin(users, eq(users.id, requestBlocks.blockedUserId)).where(eq(requestBlocks.creatorUserId, creatorId));
  return rows.sort((a, b) => b.at.getTime() - a.at.getTime()).map((r) => ({ userId: r.id, name: r.name || r.handle || "Someone", handle: r.handle, since: r.at.toISOString() }));
}

/** What askers said about this creator's delivered requests, across her request blocks. */
export async function requestFeedbackTally(creatorId: string): Promise<{ helpful: number; total: number }> {
  const [r] = await db.select({ helpful: sql<number>`count(*) filter (where ${requestFeedback.helpful})::int`, total: sql<number>`count(*)::int` })
    .from(requestFeedback).innerJoin(asks, eq(asks.id, requestFeedback.askId)).innerJoin(blocks, eq(blocks.id, asks.blockId))
    .where(eq(blocks.userId, creatorId));
  return { helpful: r?.helpful ?? 0, total: r?.total ?? 0 };
}

/** One request's feedback, or null when none was left. */
export async function feedbackFor(askId: string): Promise<boolean | null> {
  const [r] = await db.select({ helpful: requestFeedback.helpful }).from(requestFeedback).where(eq(requestFeedback.askId, askId));
  return r ? r.helpful : null;
}
