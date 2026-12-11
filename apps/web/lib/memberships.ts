import "server-only";
import { assetOf, type AssetId, type LocalPricing } from "@tsunagu/core";
import { localOf, todayPrices } from "./local-pricing";
import { and, asc, eq, ne } from "drizzle-orm";
import { hasPerks, membershipConfigFromJson, membershipState, nextPeriodEnd, type MembershipConfig, type MembershipState } from "@tsunagu/core";
import { blocks, memberships, paymentRequests, receipts } from "@tsunagu/db";
import { db, payments } from "./server";

export interface MembershipBlockView { id: string; title: string; status: "draft" | "live" | "hidden"; config: MembershipConfig; local?: LocalPricing | null; userId: string;
  /** What buyers pay in: CKB, or RUSD when the creator chose it. */
  asset: AssetId }

export async function listMembershipBlocks(userId: string, opts: { liveOnly: boolean }): Promise<MembershipBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.type, "membership"), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived")))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  return todayPrices(rows.flatMap((r) => {
    const config = membershipConfigFromJson(r.config);
    return config && r.status !== "archived" ? [{ id: r.id, title: r.title, status: r.status, config, local: localOf(r.config), userId: r.userId, asset: assetOf(r.currency) }] : [];
  }));
}

export async function membershipBlock(id: string): Promise<MembershipBlockView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await db.select().from(blocks).where(and(eq(blocks.id, id), eq(blocks.type, "membership"), ne(blocks.status, "archived")));
  const config = r ? membershipConfigFromJson(r.config) : null;
  const view = r && config ? { id: r.id, title: r.title, status: r.status as MembershipBlockView["status"], config, local: localOf(r.config), userId: r.userId, asset: assetOf(r.currency) } : null;
  return view ? ((await todayPrices([view]))[0] ?? view) : null;
}

export interface MemberView {
  id: string | null; state: MembershipState; perks: boolean; periodEnd: string | null; monthsPaid: number;
  /** A join or renewal payment that is still on its way. */
  paying: boolean;
}

type Row = typeof memberships.$inferSelect;

/**
 * Settle the membership's pending payment: a landed one is applied once (by the reconciler for
 * payments that name their membership, here for older ones), a failed one releases the pointer.
 * When the hub reads it paid, the month is added and the request is
 * cleared in one conditional update, so a second reader cannot add the month twice.
 */
async function applyPending(row: Row): Promise<{ row: Row; paying: boolean }> {
  if (!row.renewalRequestId) return { row, paying: false };
  const reconciled = await payments.reconcile(row.renewalRequestId).catch(() => null);
  // A payment that names its membership is applied when it lands, by whoever sees it land (the
  // reconciler included), from the time it was paid (audit 05, P2-7): read the row as it is now.
  const [fresh] = await db.select().from(memberships).where(eq(memberships.id, row.id));
  if (fresh && fresh.renewalRequestId !== row.renewalRequestId) return { row: fresh, paying: false };
  const [req] = await db.select({ s: paymentRequests.status, subject: paymentRequests.subject }).from(paymentRequests).where(eq(paymentRequests.id, row.renewalRequestId));
  const status = reconciled ?? req?.s;
  if (status === "paid" && !req?.subject) {
    // Paid before payments named their subject: applied here once, from the receipt's time.
    const [receipt] = await db.select({ summary: receipts.summary }).from(receipts).where(eq(receipts.paymentRequestId, row.renewalRequestId));
    const paidAt = Date.parse((receipt?.summary as { paidAt?: string } | undefined)?.paidAt ?? "") || Date.now();
    const end = nextPeriodEnd(row.currentPeriodEnd?.getTime() ?? null, paidAt);
    const [updated] = await db.update(memberships).set({ currentPeriodEnd: new Date(end), monthsPaid: row.monthsPaid + 1, renewalRequestId: null, status: "active" })
      .where(and(eq(memberships.id, row.id), eq(memberships.renewalRequestId, row.renewalRequestId))).returning();
    return { row: updated ?? (await db.select().from(memberships).where(eq(memberships.id, row.id)))[0] ?? row, paying: false };
  }
  if (status === "failed" || status === "expired" || status === "refunded") {
    await db.update(memberships).set({ renewalRequestId: null }).where(and(eq(memberships.id, row.id), eq(memberships.renewalRequestId, row.renewalRequestId)));
    return { row: { ...row, renewalRequestId: null }, paying: false };
  }
  return { row, paying: true };
}

export async function memberView(userId: string, blockId: string): Promise<MemberView> {
  const [found] = await db.select().from(memberships).where(and(eq(memberships.blockId, blockId), eq(memberships.memberUserId, userId)));
  if (!found) return { id: null, state: "joining", perks: false, periodEnd: null, monthsPaid: 0, paying: false };
  const { row, paying } = await applyPending(found);
  const state = membershipState({ everPaid: row.monthsPaid > 0, cancelled: row.status === "cancelled", periodEnd: row.currentPeriodEnd?.getTime() ?? 0, now: Date.now() });
  return { id: row.id, state, perks: hasPerks(state), periodEnd: row.currentPeriodEnd?.toISOString() ?? null, monthsPaid: row.monthsPaid, paying };
}

/** Members who currently have their perks. */
export async function memberCount(blockId: string): Promise<number> {
  // A join or renewal whose landing nobody has applied yet (the member away from the club, no
  // reconciler pass since) is applied first, the same once-only way the member's own view does, so
  // the creator never counts 0 after a paid join (creator audit P1-8).
  const found = await db.select().from(memberships).where(eq(memberships.blockId, blockId));
  const rows = await Promise.all(found.map(async (r) => (r.renewalRequestId ? (await applyPending(r)).row : r)));
  const now = Date.now();
  return rows.filter((r) => hasPerks(membershipState({ everPaid: r.monthsPaid > 0, cancelled: r.status === "cancelled", periodEnd: r.currentPeriodEnd?.getTime() ?? 0, now }))).length;
}

/** Every club this person belongs to (or has a payment under way for), with its state. */
export async function myMemberships(userId: string): Promise<Array<{ block: MembershipBlockView; member: MemberView }>> {
  const rows = await db.select({ blockId: memberships.blockId }).from(memberships).where(eq(memberships.memberUserId, userId));
  const out = [];
  for (const r of rows) {
    const block = await membershipBlock(r.blockId);
    if (block) out.push({ block, member: await memberView(userId, block.id) });
  }
  return out;
}
