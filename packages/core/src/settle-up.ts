/**
 * Settle-up (design board F_SettleUp): friends record who paid for what, Tsunagu works out who owes
 * whom, and simplifies it to as few payments as it can without changing anyone's total.
 */

export interface LedgerEntry {
  /** Who paid. */
  readonly paidBy: string;
  readonly amount: bigint;
  /** Who it was for, shared equally; the payer may or may not be among them. */
  readonly sharedBy: readonly string[];
  /**
   * Exact shares instead of equal ones (ADR-225), in `sharedBy`'s order, adding up to `amount`. Null
   * or missing: shared equally.
   */
  readonly shares?: readonly bigint[] | null;
}

/** Why these exact shares can't be used for this expense, or null when they can (ADR-225). */
export function sharesRefusal(amount: bigint, sharedBy: readonly string[], shares: readonly bigint[]): string | null {
  if (shares.length !== sharedBy.length) return "Give an amount for each person sharing it";
  if (shares.some((s) => s < 0n)) return "A share can't be below zero";
  const total = shares.reduce((a, s) => a + s, 0n);
  if (total !== amount) return total < amount ? "The shares add up to less than the amount" : "The shares add up to more than the amount";
  if (shares.every((s) => s === 0n)) return "Someone has to share it";
  return null;
}

export interface Settlement { readonly from: string; readonly to: string; readonly amount: bigint }

export const LEDGER_MAX_MEMBERS = 20;

/**
 * Each member's balance: positive means they are owed, negative means they owe. An amount that does
 * not divide evenly gives its leftover shannons to the first members in the list, so every entry
 * balances exactly to zero.
 */
export function balances(members: readonly string[], entries: readonly LedgerEntry[], settled: readonly Settlement[] = []): Map<string, bigint> {
  const b = new Map(members.map((m) => [m, 0n]));
  const add = (who: string, v: bigint) => b.set(who, (b.get(who) ?? 0n) + v);
  for (const e of entries) {
    if (e.sharedBy.length === 0 || e.amount <= 0n) continue;
    if (e.shares && sharesRefusal(e.amount, e.sharedBy, e.shares) === null) {
      add(e.paidBy, e.amount);
      e.sharedBy.forEach((who, i) => add(who, -(e.shares?.[i] ?? 0n)));
      continue;
    }
    add(e.paidBy, e.amount);
    const n = BigInt(e.sharedBy.length);
    const each = e.amount / n;
    let left = e.amount - each * n;
    for (const who of e.sharedBy) {
      add(who, -(each + (left > 0n ? 1n : 0n)));
      if (left > 0n) left--;
    }
  }
  // A settlement paid from A to B moves A toward zero and B toward zero.
  for (const s of settled) { add(s.from, s.amount); add(s.to, -s.amount); }
  return b;
}

/**
 * The fewest simple payments that clear every balance: repeatedly the largest debtor pays the
 * largest creditor. This never needs more than (members − 1) payments and changes no one's total.
 */
export function simplify(bal: ReadonlyMap<string, bigint>): Settlement[] {
  const debtors = [...bal].filter(([, v]) => v < 0n).map(([who, v]) => ({ who, v: -v }));
  const creditors = [...bal].filter(([, v]) => v > 0n).map(([who, v]) => ({ who, v }));
  const out: Settlement[] = [];
  const byAmount = (a: { v: bigint; who: string }, b: { v: bigint; who: string }) => (a.v === b.v ? a.who.localeCompare(b.who) : a.v > b.v ? -1 : 1);
  while (debtors.length && creditors.length) {
    debtors.sort(byAmount); creditors.sort(byAmount);
    const d = debtors[0] as { who: string; v: bigint };
    const c = creditors[0] as { who: string; v: bigint };
    const amount = d.v < c.v ? d.v : c.v;
    out.push({ from: d.who, to: c.who, amount });
    d.v -= amount; c.v -= amount;
    if (d.v === 0n) debtors.shift();
    if (c.v === 0n) creditors.shift();
  }
  return out;
}

/**
 * What a settle-up payment clears from the tab: the part of the debt it was asked for (audit 05,
 * P3-5). The payer covers the fee by paying the smallest price whose payee amount reaches that part,
 * so rounding can give the receiver a shannon or two more; counting what arrived instead left a
 * one-shannon debt the other way that nobody could pay. Never more than what actually arrived.
 */
export function settledAmount(asked: bigint, delivered: bigint): bigint {
  return delivered < asked ? delivered : asked;
}

/**
 * Why a settle-up payment of `amount` (what the receiver gets) toward a debt of `owed` is refused, or
 * null. Any part of the debt may be paid: a debt larger than the receiver's pocket can take in one
 * payment is cleared in parts, and the tab counts each part exactly (QA area E, finding 1).
 */
export function settleAmountRefusal(owed: bigint, amount: bigint): string | null {
  if (amount <= 0n) return "Pay an amount more than 0";
  if (amount > owed) return "That's more than you owe them now";
  return null;
}

/**
 * The largest debt part a pocket holding `have` can pay when the payer covers Tsunagu's fee: the
 * receiver's amount of a payment of exactly `have` (the receiver's amount only grows with the payment).
 */
export function netThatFits(have: bigint, feeBasisPoints: number): bigint {
  if (have <= 0n) return 0n;
  return have - (have * BigInt(feeBasisPoints)) / 10_000n;
}

/** A settle-up payment as the expense rule reads it: when it was made and where it stands. */
export interface SettlementMoment { readonly at: Date; readonly status: "paid" | "paying" | "failed" }

/**
 * Why `who` may not correct or remove an expense now, or null. Only the person who added it may, and
 * only while it is unpaid: no settle-up payment is on its way in the tab (it was worked out from the
 * expenses as they stand), and none has been paid since the expense was added (that payment settled
 * against it). A failed attempt moved nothing and doesn't count (QA area E, finding 5).
 */
export function expenseChangeRefusal(entry: { readonly createdBy: string; readonly createdAt: Date }, who: string, settlements: readonly SettlementMoment[]): string | null {
  if (entry.createdBy !== who) return "Only the person who added this expense can change it";
  if (settlements.some((s) => s.status === "paying")) return "A payment is on its way in this tab. Change it once that lands";
  if (settlements.some((s) => s.status === "paid" && s.at > entry.createdAt)) return "Someone has paid toward this tab since this was added, so it can't change now. Add another expense to correct it";
  return null;
}

/** How many payments everyone would make if each debt were paid separately, for "3 instead of 6". */
export function naivePaymentCount(entries: readonly LedgerEntry[]): number {
  const pairs = new Set<string>();
  for (const e of entries) e.sharedBy.forEach((who, i) => { if (who !== e.paidBy && (e.shares?.[i] ?? 1n) !== 0n) pairs.add(`${who}>${e.paidBy}`); });
  return pairs.size;
}
