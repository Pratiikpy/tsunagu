import { addWeeksIn, dayKeyIn, monthKeyIn, weekStartIn } from "./calendar.js";

/**
 * Whether people come back (PLAN 10.3): returning supporters, repeat rate and monthly cohorts for a
 * creator's Stats, and week-on-week retention for the operator page. One definition, used by both.
 *
 * A supporter's payment is a paid payment_request of a purpose where someone backs a creator. Money
 * that went back (refunded), failed, expired or is still held or waiting never counts. Split shares
 * (ADR-38) change what a creator kept, not who paid her: a payment whose whole amount went on to
 * collaborators still counts its payer. A split share she received from another creator is not a
 * supporter paying her, nor is a friend settling up a shared bill, nor an app with no person behind it.
 */
export const SUPPORT_PURPOSES = ["tip", "group_order", "goal", "shop_item", "unlock", "metered", "membership", "ask", "invoice"] as const;

const SUPPORT = new Set<string>(SUPPORT_PURPOSES);

export interface PaymentFact {
  readonly payerId: string | null | undefined;
  readonly payeeId: string;
  readonly purpose: string;
  readonly status: string;
  /** When the payer committed the money: the hub's first read of it as held or paid. */
  readonly at: Date;
}

/** A person backing someone else: paid, a supporter's purpose, a known payer who is not the payee. */
export function countsAsSupport(p: PaymentFact): boolean {
  return p.status === "paid" && SUPPORT.has(p.purpose) && !!p.payerId && p.payerId !== p.payeeId;
}

/** "2026-12" as a month number, so months can be subtracted. */
function monthIndex(key: string): number {
  const [y, m] = key.split("-").map(Number) as [number, number];
  return y * 12 + (m - 1);
}

function monthKeyOf(index: number): string {
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export interface CohortRow {
  /** "2026-10": the month these people first paid, in the creator's zone. */
  readonly month: string;
  /** How many people first paid in that month. */
  readonly people: number;
  /**
   * `again[k]` is how many of them paid in the month k + 1 after their first (one, two… months
   * later); null for a month that has not started yet.
   */
  readonly again: ReadonlyArray<number | null>;
  /** How many of them paid in any later month. */
  readonly anyLater: number;
}

export interface SupporterRetention {
  /** Different people who have paid the creator. */
  readonly people: number;
  /** Of them, the people who paid on two or more different days, in the creator's zone. */
  readonly returning: number;
  /** returning / people, or null when nobody has paid yet. */
  readonly repeatRate: number | null;
  /** The newest cohorts first-paid month by month, oldest first, at most `months` of them. */
  readonly cohorts: readonly CohortRow[];
  /** How many "months later" columns the table has (cohorts' `again` length). */
  readonly columns: number;
}

export interface RetentionOptions {
  /** The creator's saved zone (ADR-81): days and months are cut there. */
  readonly zone: string;
  readonly now: Date;
  /** How many cohort months to show, the current month included. */
  readonly months?: number;
}

/** Each person's paid days and months, from the payments that count as support. */
function activityByPerson(payments: Iterable<PaymentFact>, zone: string): Map<string, { days: Set<string>; months: Set<number> }> {
  const people = new Map<string, { days: Set<string>; months: Set<number> }>();
  for (const p of payments) {
    if (!countsAsSupport(p)) continue;
    const id = p.payerId as string;
    const seen = people.get(id) ?? { days: new Set<string>(), months: new Set<number>() };
    seen.days.add(dayKeyIn(p.at, zone));
    seen.months.add(monthIndex(monthKeyIn(p.at, zone)));
    people.set(id, seen);
  }
  return people;
}

/**
 * Who comes back to one creator, from the payments made to her. People are counted whatever asset
 * they paid in: a fan who paid in CKB one day and RUSD the next is one person, returning.
 */
export function supporterRetention(payments: Iterable<PaymentFact>, { zone, now, months = 6 }: RetentionOptions): SupporterRetention {
  const people = activityByPerson(payments, zone);
  const current = monthIndex(monthKeyIn(now, zone));
  const first = current - (months - 1);
  const columns = months - 1;
  const cohorts = new Map<number, { people: number; again: number[]; anyLater: number }>();
  for (let m = first; m <= current; m++) cohorts.set(m, { people: 0, again: Array<number>(columns).fill(0), anyLater: 0 });
  let returning = 0;
  for (const { days, months: paid } of people.values()) {
    if (days.size >= 2) returning += 1;
    const start = Math.min(...paid);
    const row = cohorts.get(start);
    if (!row) continue;
    row.people += 1;
    let later = false;
    for (const m of paid) {
      if (m <= start) continue;
      later = true;
      const k = m - start - 1;
      if (k < columns) row.again[k] = (row.again[k] ?? 0) + 1;
    }
    if (later) row.anyLater += 1;
  }
  return {
    people: people.size,
    returning,
    repeatRate: people.size > 0 ? returning / people.size : null,
    columns,
    cohorts: [...cohorts.entries()].map(([m, row]) => ({
      month: monthKeyOf(m),
      people: row.people,
      again: row.again.map((n, k) => (m + k + 1 > current ? null : n)),
      anyLater: row.anyLater,
    })),
  };
}

export interface WeekActivity {
  /** "2026-12-07": the Monday the week starts, in the zone. */
  readonly week: string;
  /** Different people active in the week. */
  readonly active: number;
  /** Of the people active the week before, how many were active in this week too. */
  readonly kept: number;
  /** Active the week before. */
  readonly before: number;
  /** kept / before, or null when nobody was active the week before. */
  readonly rate: number | null;
}

/**
 * Week-on-week retention over the last `weeks` calendar weeks (this one included), Monday to Monday
 * in `zone`. Each event is one person doing the thing being measured (paying, being paid) at a time.
 */
export function weeklyRetention(events: Iterable<{ readonly personId: string; readonly at: Date }>, { zone, now, weeks }: { zone: string; now: Date; weeks: number }): WeekActivity[] {
  const thisWeek = weekStartIn(now, zone);
  // One extra week at the front, so the first shown week has a "week before".
  const starts = Array.from({ length: weeks + 2 }, (_, i) => addWeeksIn(thisWeek, i - weeks, zone).getTime());
  const sets = Array.from({ length: weeks + 1 }, () => new Set<string>());
  for (const e of events) {
    const t = e.at.getTime();
    for (let i = 0; i < weeks + 1; i++) {
      if (t >= (starts[i] as number) && t < (starts[i + 1] as number)) { sets[i]?.add(e.personId); break; }
    }
  }
  return sets.slice(1).map((set, i) => {
    const prior = sets[i] as Set<string>;
    let kept = 0;
    for (const id of set) if (prior.has(id)) kept += 1;
    return { week: dayKeyIn(new Date(starts[i + 1] as number), zone), active: set.size, kept, before: prior.size, rate: prior.size > 0 ? kept / prior.size : null };
  });
}

/** A rate as a whole percentage ("40%"), or a dash when there is nothing to divide. */
export function percent(rate: number | null): string {
  return rate === null ? "–" : `${Math.round(rate * 100)}%`;
}

/**
 * Test accounts (PLAN 10.3): left out of the operator's numbers so they are honest. An account is a
 * test account when one of these marked it, recorded in `users.test_account`:
 * - "suite": it signed up from the e2e or QA suites, which send SUITE_HEADER on every request;
 * - "handle": its handle carries the moment it was made, the way the suites name accounts
 *   (`label + Date.now().toString(36)`, or the QA scripts' `qa…` + the last six base-36 digits);
 * - "operator": the operator marked it by hand on the operator page.
 */
export const SUITE_HEADER = "x-tsunagu-suite";
export const TEST_ACCOUNT_REASONS = ["suite", "handle", "operator"] as const;
export type TestAccountReason = (typeof TEST_ACCOUNT_REASONS)[number];

/** How close the time in a handle must be to the account's creation to count as the suites' stamp. */
export const SUITE_HANDLE_WINDOW_MS = 10 * 60_000;
const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

function base36(text: string): number | null {
  let n = 0;
  for (const ch of text) {
    const d = DIGITS.indexOf(ch);
    if (d < 0) return null;
    n = n * 36 + d;
  }
  return n;
}

/**
 * Whether a handle is one the suites made: some eight characters of it are, in base 36, the
 * millisecond it was created (within ten minutes), or it starts with "qa" and ends with the last six
 * base-36 digits of that millisecond. A person picking a name has about a one-in-a-billion chance of
 * matching the first by accident; the QA rule also needs the "qa" start.
 */
export function isSuiteHandle(handle: string | null | undefined, createdAt: Date): boolean {
  if (!handle) return false;
  const made = createdAt.getTime();
  for (let i = 0; i + 8 <= handle.length; i++) {
    const v = base36(handle.slice(i, i + 8));
    if (v !== null && Math.abs(v - made) <= SUITE_HANDLE_WINDOW_MS) return true;
  }
  if (handle.startsWith("qa") && handle.length >= 9) {
    const tail = base36(handle.slice(-6));
    const mod = 36 ** 6;
    if (tail !== null) {
      const diff = Math.abs(tail - (made % mod));
      if (Math.min(diff, mod - diff) <= SUITE_HANDLE_WINDOW_MS) return true;
    }
  }
  return false;
}
