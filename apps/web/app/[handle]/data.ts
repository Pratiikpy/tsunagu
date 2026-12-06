import "server-only";
import { and, asc, count, desc, eq, gt, isNotNull, lt, sql } from "drizzle-orm";
import { messages, paymentRequests, receipts, users } from "@tsunagu/db";
import { avatarOf, themeOf, type Avatar, type Theme } from "@tsunagu/core";
import { db } from "@/lib/server";

export interface Creator { id: string; handle: string; name: string; bio: string; theme: Theme; avatar: Avatar }
export interface WallNote { from: string; body: string }

/** A creator by public handle, or null. The handle is validated before it reaches the database. */
export async function findCreator(handle: string): Promise<Creator | null> {
  if (!/^[a-z0-9_]{3,30}$/.test(handle)) return null;
  const [u] = await db.select({ id: users.id, handle: users.handle, displayName: users.displayName, bio: users.bio, theme: users.theme, avatar: users.avatar })
    .from(users).where(eq(users.handle, handle));
  if (!u?.handle) return null;
  return { id: u.id, handle: u.handle, name: u.displayName || u.handle, bio: u.bio, theme: themeOf(u.theme), avatar: avatarOf(u.avatar) };
}

/** The newest public note from a paid payment, and how many public notes there are. */
export async function wallTeaser(creatorId: string): Promise<{ latest: WallNote | null; total: number }> {
  const paidPublic = and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "paid"), eq(messages.public, true));
  const [latest] = await db.select({ body: messages.body, from: receipts.payerLabel })
    .from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .where(paidPublic).orderBy(desc(paymentRequests.updatedAt)).limit(1);
  const [n] = await db.select({ n: count() }).from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id)).where(paidPublic);
  return { latest: latest ? { from: latest.from ?? "Someone", body: latest.body } : null, total: n?.n ?? 0 };
}

export interface WallEntry { id: string; from: string; body: string; purpose: string; paid: bigint; at: Date; payerId: string | null; reply: string | null }
export const WALL_PAGE = 30;

/** Public notes on paid payments to a creator, newest first, one page at a time. */
export async function wallPage(creatorId: string, before: Date | null): Promise<WallEntry[]> {
  const rows = await db.select({
    id: messages.id, body: messages.body, reply: messages.reply, purpose: paymentRequests.purpose, from: receipts.payerLabel, payerId: paymentRequests.payerUserId,
    amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, at: paymentRequests.updatedAt,
  }).from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "paid"), eq(messages.public, true),
      before ? lt(paymentRequests.updatedAt, before) : undefined))
    .orderBy(desc(paymentRequests.updatedAt)).limit(WALL_PAGE);
  return rows.map((r) => ({ id: r.id, from: r.from ?? "Someone", body: r.body, purpose: r.purpose, paid: r.amount + r.fee, at: r.at, payerId: r.payerId, reply: r.reply }));
}

/** Public notes on payments that became paid after `after`, oldest first (for the stream overlay). */
export async function wallSince(creatorId: string, after: Date, limit = 10): Promise<WallEntry[]> {
  const rows = await db.select({
    id: messages.id, body: messages.body, reply: messages.reply, purpose: paymentRequests.purpose, from: receipts.payerLabel, payerId: paymentRequests.payerUserId,
    amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, at: paymentRequests.updatedAt,
  }).from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "paid"), eq(messages.public, true), gt(paymentRequests.updatedAt, after)))
    .orderBy(asc(paymentRequests.updatedAt)).limit(limit);
  return rows.map((r) => ({ id: r.id, from: r.from ?? "Someone", body: r.body, purpose: r.purpose, paid: r.amount + r.fee, at: r.at, payerId: r.payerId, reply: r.reply }));
}

export interface Supporter { payerId: string; name: string; total: bigint; notes: number }

/**
 * Each supporter's public total to this creator: paid payments that carry a public note, so a
 * level never reveals private payments. Biggest first.
 */
export async function publicSupporters(creatorId: string): Promise<Supporter[]> {
  const rows = await db.select({
    payerId: paymentRequests.payerUserId,
    name: sql<string>`max(${receipts.payerLabel})`,
    total: sql<string>`sum(${paymentRequests.assetAmount} + ${paymentRequests.platformFee})`,
    notes: count(),
  }).from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "paid"), eq(messages.public, true), isNotNull(paymentRequests.payerUserId)))
    .groupBy(paymentRequests.payerUserId)
    .orderBy(sql`sum(${paymentRequests.assetAmount} + ${paymentRequests.platformFee}) desc`);
  return rows.map((r) => ({ payerId: r.payerId as string, name: r.name ?? "Someone", total: BigInt(r.total), notes: r.notes }));
}
