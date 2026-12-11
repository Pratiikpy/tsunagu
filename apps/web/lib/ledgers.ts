import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { balances, naivePaymentCount, parseCkb, sharesRefusal, simplify, TIP_MAX, type LedgerEntry, type Settlement } from "@tsunagu/core";
import { ledgerEntries, ledgerMembers, ledgers, ledgerSettlements, paymentRequests, users } from "@tsunagu/db";
import { db, payments } from "./server";

export interface LedgerView {
  id: string; title: string; inviteSlug: string; ownerId: string;
  members: Array<{ id: string; handle: string; name: string }>;
  entries: Array<{ id: string; description: string; amount: string; paidBy: string; sharedBy: string[]; /** Exact shares, or null when equal (ADR-225). */ shares: string[] | null; createdBy: string; at: string }>;
  balances: Record<string, string>;
  /** The simplified payments that clear everything, after the settlements already paid. */
  plan: Array<{ from: string; to: string; amount: string }>;
  naiveCount: number;
  /**
   * Payments made in the tab. "paying" is a payment on its way; "failed" one that moved nothing (kept
   * for the rules, never shown as a payment: QA area E, finding 2).
   */
  settlements: Array<{ id: string; from: string; to: string; amount: string; status: "paid" | "paying" | "failed"; at: string }>;
}

/**
 * How long a settle-up payment may stay asked-for with nothing sent before it is given up, once the
 * hub confirms the payer's pocket never sent it (the same rule as an unpaid join, ADR-58). A pocket
 * that pays sends within seconds of the request, so a minute is never a payment still leaving.
 */
export const UNSENT_SETTLE_GRACE_MS = 60_000;

export async function isMember(ledgerId: string, userId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(ledgerId)) return false;
  const [m] = await db.select({ id: ledgerMembers.id }).from(ledgerMembers).where(and(eq(ledgerMembers.ledgerId, ledgerId), eq(ledgerMembers.userId, userId)));
  return Boolean(m);
}

type RequestStatus = string;

/**
 * Where one settle-up payment stands, read from the hub. A request still asked-for after the grace
 * period is given up if the payer's pocket never sent it (payments.abandonUnpaid cancels the
 * receiver's invoice first, so a late payment can't land): before this, two settle requests at the
 * same moment left one that was never sent reading "On its way" and locking Pay for an hour (QA area
 * E, finding 3). One on its way, held or paid is never touched.
 */
async function settlementStatus(reqId: string, dbStatus: RequestStatus, createdAt: Date): Promise<RequestStatus> {
  if (!["open", "waiting", "held"].includes(dbStatus)) return dbStatus;
  const now = (await payments.reconcile(reqId).catch(() => null)) ?? dbStatus;
  if (now !== "open" || Date.now() - createdAt.getTime() < UNSENT_SETTLE_GRACE_MS) return now;
  const after = await payments.abandonUnpaid(reqId).catch(() => now);
  return after === "not_yours" ? now : after;
}

/** The database, or a transaction on it. */
type Queryable = Pick<typeof db, "select">;

/**
 * Everything about one tab, with settlement payments recomputed from the hub first (`live`). With
 * `live` false it reads only what is stored, through `q`: that is how a settle-up reads the tab inside
 * its locked transaction, on its own connection and with no hub call (audit 05, P2-4).
 */
export async function ledgerView(ledgerId: string, q: Queryable = db, live = true): Promise<LedgerView | null> {
  const [l] = await q.select().from(ledgers).where(eq(ledgers.id, ledgerId));
  if (!l) return null;
  const members = await q.select({ id: users.id, handle: users.handle, name: users.displayName }).from(ledgerMembers)
    .innerJoin(users, eq(ledgerMembers.userId, users.id)).where(eq(ledgerMembers.ledgerId, l.id)).orderBy(asc(ledgerMembers.createdAt));
  const entries = await q.select().from(ledgerEntries).where(eq(ledgerEntries.ledgerId, l.id)).orderBy(desc(ledgerEntries.createdAt));
  const settleRows = await q.select({ s: ledgerSettlements, status: paymentRequests.status, reqId: paymentRequests.id, reqAt: paymentRequests.createdAt }).from(ledgerSettlements)
    .innerJoin(paymentRequests, eq(ledgerSettlements.paymentRequestId, paymentRequests.id)).where(eq(ledgerSettlements.ledgerId, l.id)).orderBy(desc(ledgerSettlements.createdAt));
  const settlements = [];
  for (const r of settleRows) {
    const status = live ? await settlementStatus(r.reqId, r.status, r.reqAt) : r.status;
    settlements.push({ id: r.s.id, from: r.s.fromUserId, to: r.s.toUserId, amount: r.s.amount.toString(), at: r.s.createdAt.toISOString(),
      status: status === "paid" ? "paid" as const : ["open", "waiting", "held"].includes(status) ? "paying" as const : "failed" as const });
  }
  const ids = members.map((m) => m.id);
  const ledgerEntriesCore: LedgerEntry[] = entries.map((e) => ({ paidBy: e.paidByUserId, amount: e.amount, sharedBy: e.sharedBy, shares: e.shares ? e.shares.map((s) => BigInt(s)) : null }));
  const paid: Settlement[] = settlements.filter((s) => s.status === "paid").map((s) => ({ from: s.from, to: s.to, amount: BigInt(s.amount) }));
  const bal = balances(ids, ledgerEntriesCore, paid);
  return {
    id: l.id, title: l.title, inviteSlug: l.inviteSlug, ownerId: l.ownerUserId,
    members: members.map((m) => ({ id: m.id, handle: m.handle ?? "", name: m.name || m.handle || "" })),
    entries: entries.map((e) => ({ id: e.id, description: e.description, amount: e.amount.toString(), paidBy: e.paidByUserId, sharedBy: e.sharedBy, shares: e.shares ?? null, createdBy: e.createdByUserId, at: e.createdAt.toISOString() })),
    balances: Object.fromEntries([...bal].map(([k, v]) => [k, v.toString()])),
    plan: simplify(bal).map((s) => ({ from: s.from, to: s.to, amount: s.amount.toString() })),
    naiveCount: naivePaymentCount(ledgerEntriesCore), settlements,
  };
}

/** An expense as sent by the tab screen, checked against the tab's members. */
export type ExpenseInput = { description: string; amount: bigint; paidBy: string; sharedBy: string[]; /** Exact shares as shannon strings in `sharedBy` order, or null when shared equally. */ shares: string[] | null };

/** Read and check an expense from a request body: the expense, or the sentence saying what is wrong. */
export async function readExpense(ledgerId: string, body: { description?: unknown; amount?: unknown; paidBy?: unknown; sharedBy?: unknown; shares?: unknown } | null): Promise<ExpenseInput | string> {
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (!description || description.length > 80) return "What was it for? Up to 80 characters";
  let amount: bigint;
  try { amount = parseCkb(String(body?.amount ?? "")); } catch { return "The amount is a number of CKB, like 12 or 2.5"; }
  if (amount <= 0n || amount > TIP_MAX * 10n) return "Between 0.00000001 and 1,000,000 CKB";
  const members = new Set((await db.select({ id: ledgerMembers.userId }).from(ledgerMembers).where(eq(ledgerMembers.ledgerId, ledgerId))).map((m) => m.id));
  const paidBy = typeof body?.paidBy === "string" ? body.paidBy : "";
  const sharedBy = Array.isArray(body?.sharedBy) ? [...new Set((body.sharedBy as unknown[]).filter((s): s is string => typeof s === "string"))] : [];
  if (!members.has(paidBy)) return "Who paid must be in the tab";
  if (sharedBy.length === 0 || sharedBy.some((s) => !members.has(s))) return "Pick who shares it, from the tab";
  // Exact amounts per person (ADR-225): typed as CKB, in the order of `sharedBy`, adding up exactly.
  if (body?.shares === undefined || body.shares === null) return { description, amount, paidBy, sharedBy, shares: null };
  if (!Array.isArray(body.shares)) return "Give an amount for each person sharing it";
  const shares: bigint[] = [];
  for (const s of body.shares as unknown[]) {
    try { shares.push(parseCkb(String(s ?? ""))); } catch { return "Each share is a number of CKB, like 12 or 0"; }
  }
  const refusal = sharesRefusal(amount, sharedBy, shares);
  if (refusal) return refusal;
  return { description, amount, paidBy, sharedBy, shares: shares.map((s) => s.toString()) };
}

export async function myLedgers(userId: string): Promise<Array<{ id: string; title: string; members: number }>> {
  const mine = await db.select({ id: ledgers.id, title: ledgers.title }).from(ledgerMembers).innerJoin(ledgers, eq(ledgerMembers.ledgerId, ledgers.id))
    .where(eq(ledgerMembers.userId, userId)).orderBy(desc(ledgers.createdAt));
  if (mine.length === 0) return [];
  const counts = await db.select({ ledgerId: ledgerMembers.ledgerId }).from(ledgerMembers).where(inArray(ledgerMembers.ledgerId, mine.map((m) => m.id)));
  return mine.map((m) => ({ ...m, members: counts.filter((c) => c.ledgerId === m.id).length }));
}
