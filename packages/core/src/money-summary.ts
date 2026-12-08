import { ASSETS, assetOf, type AssetId } from "./assets.js";
import { monthKeyIn, zonedInstant, zonedParts } from "./calendar.js";

/**
 * What a creator earned, split the way she thinks of it: by the kind of block that took the money.
 * Every figure stays in its own asset; CKB and RUSD are never added together.
 */
export const EARNING_KINDS = ["orders", "treats", "unlocks", "shop", "clubs", "questions", "other"] as const;
export type EarningKind = (typeof EARNING_KINDS)[number];

export const EARNING_KIND_LABEL: Readonly<Record<EarningKind, string>> = {
  orders: "Orders", treats: "Treats", unlocks: "Unlocks", shop: "Shop", clubs: "Clubs", questions: "Questions", other: "Other",
};

/** Which payment purposes each kind covers, for a legend's description. */
export const EARNING_KIND_COVERS: Readonly<Record<EarningKind, string>> = {
  orders: "group orders and goals", treats: "tip jars", unlocks: "unlocks and chapters", shop: "shop items and invoices",
  clubs: "memberships", questions: "questions, commissions and bookings", other: "apps, split shares and settle-up",
};

const PURPOSE_KIND: Readonly<Record<string, EarningKind>> = {
  group_order: "orders", goal: "orders", tip: "treats", unlock: "unlocks", metered: "unlocks",
  shop_item: "shop", invoice: "shop", membership: "clubs", ask: "questions",
};

export function earningKind(purpose: string): EarningKind {
  return PURPOSE_KIND[purpose] ?? "other";
}

/**
 * One payment that reached a creator, as the money screens read it: what reached her pocket (after
 * Tsunagu's fee) and the split shares recorded on it for collaborators (ADR-21).
 */
export interface PaidToCreator {
  readonly purpose: string;
  readonly assetId: string | null | undefined;
  /** What reached her: the payment's amount after Tsunagu's fee. */
  readonly amount: bigint;
  /** Split shares owed to collaborators from this payment, sent or still to send. */
  readonly sharedOut: bigint;
}

/**
 * What a creator earned from one payment: what reached her less the collaborators' split shares on
 * it. The owner keeps the remainder (ADR-21), so a share is never hers, sent yet or not. This is the
 * one definition Home, Money and Stats use, so their figures agree with each other and, once the
 * shares are sent, with the pocket's own balance at the hub.
 */
export function earnedFrom(row: PaidToCreator): bigint {
  const kept = row.amount - row.sharedOut;
  return kept > 0n ? kept : 0n;
}

/**
 * Each payment as the earning it is: `amount` becomes what she kept (net of split shares), every
 * other field as it was. Feed the result to `splitByKind`, `earningsByMonth` or `sumByAsset`.
 */
export function asEarnings<T extends PaidToCreator>(rows: Iterable<T>): T[] {
  return [...rows].map((row) => ({ ...row, amount: earnedFrom(row) }));
}

/** What went back to the people who paid, per payment: everything they put in, Tsunagu's fee included. */
export function returnedAmount(row: { readonly amount: bigint; readonly fee: bigint }): bigint {
  return row.amount + row.fee;
}

export interface KindPart { readonly kind: EarningKind; readonly amount: bigint }
/** One asset's earnings, with the parts per kind in the fixed kind order (kinds with nothing left out). */
export interface KindSplit { readonly asset: AssetId; readonly total: bigint; readonly parts: readonly KindPart[] }

export interface EarningRow { readonly purpose: string; readonly assetId: string | null | undefined; readonly amount: bigint }

/** Earnings split by kind, one split per asset that has any (CKB first). */
export function splitByKind(rows: Iterable<EarningRow>): KindSplit[] {
  const sums = new Map<AssetId, Map<EarningKind, bigint>>();
  for (const row of rows) {
    if (row.amount === 0n) continue;
    const asset = assetOf(row.assetId);
    const kinds = sums.get(asset) ?? new Map<EarningKind, bigint>();
    const kind = earningKind(row.purpose);
    kinds.set(kind, (kinds.get(kind) ?? 0n) + row.amount);
    sums.set(asset, kinds);
  }
  return ASSETS.flatMap((asset) => {
    const kinds = sums.get(asset);
    if (!kinds) return [];
    const parts = EARNING_KINDS.flatMap((kind) => {
      const amount = kinds.get(kind) ?? 0n;
      return amount !== 0n ? [{ kind, amount }] : [];
    });
    const total = parts.reduce((s, p) => s + p.amount, 0n);
    return total !== 0n ? [{ asset, total, parts }] : [];
  });
}

/** "2026-12": a moment's month, in UTC. */
export function monthKey(at: Date, timeZone = "UTC"): string {
  return monthKeyIn(at, timeZone);
}

/** The `n` months up to and including `now`'s month in `timeZone`, oldest first. */
export function lastMonths(now: Date, n: number, timeZone = "UTC"): string[] {
  const p = zonedParts(now, timeZone);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(p.year, p.month - 1 - (n - 1 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

/**
 * The first instant of a month and of the month after it, each at midnight in `timeZone` (the
 * creator's own), or null for anything that isn't "YYYY-MM".
 */
export function monthRange(month: string, timeZone = "UTC"): { start: Date; end: Date } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const year = Number(m[1]);
  const index = Number(m[2]) - 1;
  if (index < 0 || index > 11) return null;
  return { start: zonedInstant(timeZone, year, index + 1, 1), end: zonedInstant(timeZone, year, index + 2, 1) };
}

export interface MonthEarnings { readonly month: string; readonly total: bigint; readonly parts: readonly KindPart[] }
/** One asset's months, oldest first, and the biggest month (to scale a chart). */
export interface AssetMonths { readonly asset: AssetId; readonly months: readonly MonthEarnings[]; readonly peak: bigint }

/** Earnings per month (cut in `timeZone`) for the months given, one chart per asset that earned in any of them. */
export function earningsByMonth(rows: Iterable<EarningRow & { readonly at: Date }>, months: readonly string[], timeZone = "UTC"): AssetMonths[] {
  const byMonth = new Map<string, EarningRow[]>(months.map((m) => [m, []]));
  for (const row of rows) byMonth.get(monthKey(row.at, timeZone))?.push(row);
  const splits = months.map((month) => ({ month, splits: splitByKind(byMonth.get(month) ?? []) }));
  return ASSETS.flatMap((asset) => {
    const series = splits.map(({ month, splits: s }) => {
      const split = s.find((x) => x.asset === asset);
      return { month, total: split?.total ?? 0n, parts: split?.parts ?? [] };
    });
    const peak = series.reduce((p, m) => (m.total > p ? m.total : p), 0n);
    return peak > 0n ? [{ asset, months: series, peak }] : [];
  });
}

/** `part` as a percentage of `whole`, to two decimals, computed exactly on the amounts. Zero of nothing. */
export function shareOf(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  return Number((part * 10_000n) / whole) / 100;
}
