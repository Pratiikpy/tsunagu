import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { balances, naivePaymentCount, simplify, type LedgerEntry, type Settlement } from "@tsunagu/core";
import { ledgerEntries, ledgerMembers, ledgers, ledgerSettlements, paymentRequests, users } from "@tsunagu/db";
import { db, payments } from "./server";

export interface LedgerView {
  id: string; title: string; inviteSlug: string; ownerId: string;
  members: Array<{ id: string; handle: string; name: string }>;
  entries: Array<{ id: string; description: string; amount: string; paidBy: string; sharedBy: string[]; at: string }>;
  balances: Record<string, string>;
  /** The simplified payments that clear everything, after the settlements already paid. */
  plan: Array<{ from: string; to: string; amount: string }>;
  naiveCount: number;
  settlements: Array<{ id: string; from: string; to: string; amount: string; status: "paid" | "paying" | "failed"; at: string }>;
}

export async function isMember(ledgerId: string, userId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(ledgerId)) return false;
  const [m] = await db.select({ id: ledgerMembers.id }).from(ledgerMembers).where(and(eq(ledgerMembers.ledgerId, ledgerId), eq(ledgerMembers.userId, userId)));
  return Boolean(m);
}

/** Everything about one tab, with settlement payments recomputed from the hub first. */
export async function ledgerView(ledgerId: string): Promise<LedgerView | null> {
  const [l] = await db.select().from(ledgers).where(eq(ledgers.id, ledgerId));
  if (!l) return null;
  const members = await db.select({ id: users.id, handle: users.handle, name: users.displayName }).from(ledgerMembers)
    .innerJoin(users, eq(ledgerMembers.userId, users.id)).where(eq(ledgerMembers.ledgerId, l.id)).orderBy(asc(ledgerMembers.createdAt));
  const entries = await db.select().from(ledgerEntries).where(eq(ledgerEntries.ledgerId, l.id)).orderBy(desc(ledgerEntries.createdAt));
  const settleRows = await db.select({ s: ledgerSettlements, status: paymentRequests.status, reqId: paymentRequests.id }).from(ledgerSettlements)
    .innerJoin(paymentRequests, eq(ledgerSettlements.paymentRequestId, paymentRequests.id)).where(eq(ledgerSettlements.ledgerId, l.id)).orderBy(desc(ledgerSettlements.createdAt));
  const settlements = [];
  for (const r of settleRows) {
    const status = ["open", "waiting", "held"].includes(r.status) ? ((await payments.reconcile(r.reqId).catch(() => null)) ?? r.status) : r.status;
    settlements.push({ id: r.s.id, from: r.s.fromUserId, to: r.s.toUserId, amount: r.s.amount.toString(), at: r.s.createdAt.toISOString(),
      status: status === "paid" ? "paid" as const : ["open", "waiting", "held"].includes(status) ? "paying" as const : "failed" as const });
  }
  const ids = members.map((m) => m.id);
  const ledgerEntriesCore: LedgerEntry[] = entries.map((e) => ({ paidBy: e.paidByUserId, amount: e.amount, sharedBy: e.sharedBy }));
  const paid: Settlement[] = settlements.filter((s) => s.status === "paid").map((s) => ({ from: s.from, to: s.to, amount: BigInt(s.amount) }));
  const bal = balances(ids, ledgerEntriesCore, paid);
  return {
    id: l.id, title: l.title, inviteSlug: l.inviteSlug, ownerId: l.ownerUserId,
    members: members.map((m) => ({ id: m.id, handle: m.handle ?? "", name: m.name || m.handle || "" })),
    entries: entries.map((e) => ({ id: e.id, description: e.description, amount: e.amount.toString(), paidBy: e.paidByUserId, sharedBy: e.sharedBy, at: e.createdAt.toISOString() })),
    balances: Object.fromEntries([...bal].map(([k, v]) => [k, v.toString()])),
    plan: simplify(bal).map((s) => ({ from: s.from, to: s.to, amount: s.amount.toString() })),
    naiveCount: naivePaymentCount(ledgerEntriesCore), settlements,
  };
}

export async function myLedgers(userId: string): Promise<Array<{ id: string; title: string; members: number }>> {
  const mine = await db.select({ id: ledgers.id, title: ledgers.title }).from(ledgerMembers).innerJoin(ledgers, eq(ledgerMembers.ledgerId, ledgers.id))
    .where(eq(ledgerMembers.userId, userId)).orderBy(desc(ledgers.createdAt));
  if (mine.length === 0) return [];
  const counts = await db.select({ ledgerId: ledgerMembers.ledgerId }).from(ledgerMembers).where(inArray(ledgerMembers.ledgerId, mine.map((m) => m.id)));
  return mine.map((m) => ({ ...m, members: counts.filter((c) => c.ledgerId === m.id).length }));
}
