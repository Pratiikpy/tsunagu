import "server-only";
import { and, count, desc, eq } from "drizzle-orm";
import { messages, paymentRequests, receipts, users } from "@tsunagu/db";
import { db } from "@/lib/server";

export interface Creator { id: string; handle: string; name: string; bio: string }
export interface WallNote { from: string; body: string }

/** A creator by public handle, or null. The handle is validated before it reaches the database. */
export async function findCreator(handle: string): Promise<Creator | null> {
  if (!/^[a-z0-9_]{3,30}$/.test(handle)) return null;
  const [u] = await db.select({ id: users.id, handle: users.handle, displayName: users.displayName, bio: users.bio })
    .from(users).where(eq(users.handle, handle));
  if (!u?.handle) return null;
  return { id: u.id, handle: u.handle, name: u.displayName || u.handle, bio: u.bio };
}

/** The newest public note from a paid payment, and how many public notes there are. */
export async function wallTeaser(creatorId: string): Promise<{ latest: WallNote | null; total: number }> {
  const paidPublic = and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "paid"), eq(messages.public, true));
  const [latest] = await db.select({ body: messages.body, from: receipts.payerLabel })
    .from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .where(paidPublic).orderBy(desc(paymentRequests.createdAt)).limit(1);
  const [n] = await db.select({ n: count() }).from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id)).where(paidPublic);
  return { latest: latest ? { from: latest.from ?? "Someone", body: latest.body } : null, total: n?.n ?? 0 };
}
