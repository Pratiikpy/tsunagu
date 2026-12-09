import { ASSETS, assetOf, formatAmount, type AssetId } from "./assets.js";

/**
 * Money received or owed, kept apart per asset. Amounts in different assets are never added
 * together: a total is one figure per asset, and an asset with nothing in it is simply absent.
 */
export type AssetTotals = Partial<Record<AssetId, bigint>>;

/** A copy of `totals` with `amount` added to the asset named by the stored id (unknown reads as CKB). */
export function addToTotals(totals: AssetTotals, storedAsset: string | null | undefined, amount: bigint): AssetTotals {
  const asset = assetOf(storedAsset);
  return { ...totals, [asset]: (totals[asset] ?? 0n) + amount };
}

/** Sum rows by their asset. */
export function sumByAsset(rows: Iterable<{ readonly assetId: string | null | undefined; readonly amount: bigint }>): AssetTotals {
  let totals: AssetTotals = {};
  for (const row of rows) totals = addToTotals(totals, row.assetId, row.amount);
  return totals;
}

/** The assets with a non-zero total, in the fixed asset order (CKB first). */
export function totalsEntries(totals: AssetTotals): Array<[AssetId, bigint]> {
  return ASSETS.flatMap((asset) => {
    const amount = totals[asset];
    return amount !== undefined && amount !== 0n ? [[asset, amount] as [AssetId, bigint]] : [];
  });
}

export function isZeroTotals(totals: AssetTotals): boolean {
  return totalsEntries(totals).length === 0;
}

/** One asset's part of a total (zero when it has none). */
export function totalIn(totals: AssetTotals, asset: AssetId): bigint {
  return totals[asset] ?? 0n;
}

/** "120 CKB · 4.5 RUSD": each non-zero asset's total, or `empty` when there is none. */
export function formatTotals(totals: AssetTotals, empty = "0 CKB"): string {
  const parts = totalsEntries(totals).map(([asset, amount]) => formatAmount(amount, asset));
  return parts.length > 0 ? parts.join(" · ") : empty;
}

/** Totals as plain strings, to hand to a client component. */
export function totalsToStrings(totals: AssetTotals): Record<string, string> {
  return Object.fromEntries(totalsEntries(totals).map(([asset, amount]) => [asset, amount.toString()]));
}

/** The inverse of `totalsToStrings`; entries that are not whole non-negative numbers are dropped. */
export function totalsFromStrings(raw: Readonly<Record<string, string>>): AssetTotals {
  const totals: AssetTotals = {};
  for (const [key, value] of Object.entries(raw)) {
    if ((ASSETS as readonly string[]).includes(key) && /^\d{1,30}$/.test(value)) totals[key as AssetId] = BigInt(value);
  }
  return totals;
}

/**
 * What an amount was worth in `currency`, from the rates stored with the payment (units of
 * `currency` per CKB, and per BTC when the quote has them). RUSD is a dollar, so it is worth its own
 * amount in dollars and reaches other currencies through the dollar's CKB price. wBTC is counted in
 * sats, worth the stored BTC price. Null when the quote has no usable rate.
 */
export function worthInCurrency(amount: bigint, asset: AssetId, perCkb: Readonly<Record<string, number>> | null | undefined, currency: string,
  perBtc?: Readonly<Record<string, number>> | null): number | null {
  const usable = (r: unknown): number | null => (typeof r === "number" && Number.isFinite(r) && r > 0 ? r : null);
  const rate = (code: string): number | null => usable(perCkb?.[code]);
  if (asset === "wbtc") {
    const r = usable(perBtc?.[currency]);
    return r === null ? null : (Number(amount) / 1e8) * r;
  }
  const units = Number(amount) / 1e8;
  if (asset === "ckb") {
    const r = rate(currency);
    return r === null ? null : units * r;
  }
  if (currency === "usd") return units;
  const target = rate(currency);
  const usd = rate("usd");
  return target === null || usd === null ? null : (units * target) / usd;
}
