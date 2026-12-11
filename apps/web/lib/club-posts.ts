import "server-only";
import { and, desc, eq, gt, inArray, lte } from "drizzle-orm";
import { hasPerks, membershipState } from "@tsunagu/core";
import { blocks, clubPosts, keepsakeEvents, keepsakes, mediaAssets, memberships, paymentRequests, users } from "@tsunagu/db";
import type { PostFile } from "./club-post-files";
import { db } from "./server";

/** How long a proven keepsake pass keeps posts open after the holder signs (ADR-195). */
export const PASS_PROOF_MS = 24 * 3_600_000;

export type PostAccess =
  | { read: true; as: "creator" | "member" | "pass"; until: Date | null }
  | { read: false; reason: "signed-out" | "not-member" | "lapsed" };

/**
 * Who may read a club's members-only posts (ADR-195): the creator; a member whose paid month is
 * running; and whoever proved, within the last day, that their wallet holds a keepsake pass of this
 * club, for the posts made up to the end of the month that pass paid for.
 */
export async function postAccess(blockId: string, viewerId: string | null): Promise<PostAccess> {
  if (!viewerId) return { read: false, reason: "signed-out" };
  const [b] = await db.select({ owner: blocks.userId }).from(blocks).where(and(eq(blocks.id, blockId), eq(blocks.type, "membership")));
  if (!b) return { read: false, reason: "not-member" };
  if (b.owner === viewerId) return { read: true, as: "creator", until: null };
  const [m] = await db.select().from(memberships).where(and(eq(memberships.blockId, blockId), eq(memberships.memberUserId, viewerId)));
  if (m) {
    const state = membershipState({ everPaid: m.monthsPaid > 0, cancelled: m.status === "cancelled", periodEnd: m.currentPeriodEnd?.getTime() ?? 0, now: Date.now() });
    if (hasPerks(state)) return { read: true, as: "member", until: null };
  }
  const [pass] = await db.select({ validUntil: keepsakes.validUntil }).from(keepsakeEvents)
    .innerJoin(keepsakes, eq(keepsakeEvents.keepsakeId, keepsakes.id)).innerJoin(paymentRequests, eq(keepsakes.paymentRequestId, paymentRequests.id))
    .where(and(eq(keepsakeEvents.userId, viewerId), eq(keepsakeEvents.action, "open"), eq(keepsakes.kind, "membership"), eq(paymentRequests.blockId, blockId),
      gt(keepsakeEvents.createdAt, new Date(Date.now() - PASS_PROOF_MS))))
    .orderBy(desc(keepsakes.validUntil)).limit(1);
  if (pass?.validUntil) return { read: true, as: "pass", until: pass.validUntil };
  return { read: false, reason: m && m.monthsPaid > 0 ? "lapsed" : "not-member" };
}

export interface PostView { id: string; body: string; imageId: string | null; at: string; /** An encrypted file attached to it (ADR-224). */ file: PostFile | null }

/** The posts a reader may see, newest first. */
export async function postsFor(blockId: string, access: PostAccess, limit = 30): Promise<PostView[]> {
  if (!access.read) return [];
  const rows = await db.select({ p: clubPosts, f: { id: mediaAssets.id, fileName: mediaAssets.fileName, mime: mediaAssets.mime, bytes: mediaAssets.bytes } }).from(clubPosts)
    .leftJoin(mediaAssets, eq(mediaAssets.id, clubPosts.mediaAssetId))
    .where(and(eq(clubPosts.blockId, blockId), access.until ? lte(clubPosts.createdAt, access.until) : undefined))
    .orderBy(desc(clubPosts.createdAt)).limit(limit);
  return rows.map(({ p, f }) => ({ id: p.id, body: p.body, imageId: p.imageId, at: p.createdAt.toISOString(),
    file: f?.id ? { assetId: f.id, fileName: f.fileName ?? "file", mime: f.mime ?? "application/octet-stream", bytes: f.bytes } : null }));
}

/** How many posts a club has, for the locked teaser a non-member sees. */
export async function postCount(blockId: string): Promise<number> {
  return (await db.select({ id: clubPosts.id }).from(clubPosts).where(eq(clubPosts.blockId, blockId))).length;
}

export interface MemberRow { handle: string | null; name: string; since: string; paidThrough: string | null; months: number; state: string }

/** The creator's member list (ADR-195): who, since when, paid through, and their state now. */
export async function memberList(blockId: string): Promise<MemberRow[]> {
  const rows = await db.select({ m: memberships, handle: users.handle, name: users.displayName }).from(memberships)
    .innerJoin(users, eq(users.id, memberships.memberUserId))
    .where(and(eq(memberships.blockId, blockId), gt(memberships.monthsPaid, 0))).orderBy(desc(memberships.currentPeriodEnd));
  const now = Date.now();
  return rows.map((r) => ({
    handle: r.handle, name: r.name || r.handle || "Someone", since: r.m.createdAt.toISOString(), paidThrough: r.m.currentPeriodEnd?.toISOString() ?? null, months: r.m.monthsPaid,
    state: membershipState({ everPaid: true, cancelled: r.m.status === "cancelled", periodEnd: r.m.currentPeriodEnd?.getTime() ?? 0, now }),
  }));
}

/** Members whose perks are running now, for telling them about a new post. */
export async function currentMemberIds(blockId: string): Promise<string[]> {
  const rows = await db.select({ id: memberships.memberUserId, status: memberships.status, end: memberships.currentPeriodEnd, months: memberships.monthsPaid })
    .from(memberships).where(and(eq(memberships.blockId, blockId), inArray(memberships.status, ["active", "cancelled"])));
  const now = Date.now();
  return rows.filter((r) => hasPerks(membershipState({ everPaid: r.months > 0, cancelled: r.status === "cancelled", periodEnd: r.end?.getTime() ?? 0, now }))).map((r) => r.id);
}
