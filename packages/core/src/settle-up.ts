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

/** How many payments everyone would make if each debt were paid separately, for "3 instead of 6". */
export function naivePaymentCount(entries: readonly LedgerEntry[]): number {
  const pairs = new Set<string>();
  for (const e of entries) for (const who of e.sharedBy) if (who !== e.paidBy) pairs.add(`${who}>${e.paidBy}`);
  return pairs.size;
}
