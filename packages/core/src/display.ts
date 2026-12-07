import { ASSET_INFO, type AssetId } from "./assets.js";
import { SHANNONS_PER_CKB } from "./money.js";

/**
 * How much precision people see. Money moves to the shannon (eight decimals) and every record keeps
 * that; screens show what a person can read at a glance:
 *
 * - An amount in their own money: two decimals (none for yen, won, rupiah and dong), and "< $0.01"
 *   for something worth less than the smallest coin, never "$0.0053".
 * - A balance in CKB or RUSD: two decimals from 1 up, four below 1, rounded down, so a pocket never
 *   shows more than it holds ("383.84 CKB", not "383.84939091 CKB").
 * - A price, a charge or a receipt keeps its exact amount: those are what is paid.
 */

/** Currencies with no minor unit in everyday prices. */
const WHOLE_CURRENCIES = new Set(["jpy", "krw", "idr", "vnd"]);

/** "$4.95", "¥731", "< $0.01": an amount in the viewer's own money, at everyday precision. */
export function formatLocalMoney(amount: number, currency: string, locale?: string): string {
  const code = currency.toUpperCase();
  const digits = WHOLE_CURRENCIES.has(currency.toLowerCase()) ? 0 : 2;
  const fmt = new Intl.NumberFormat(locale, { style: "currency", currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits });
  const smallest = 10 ** -digits;
  if (!Number.isFinite(amount)) return fmt.format(0);
  if (amount > 0 && amount < smallest) return `< ${fmt.format(smallest)}`;
  return fmt.format(amount);
}

/** Decimals a balance shows: two from 1 up, four below 1. */
function balanceDecimals(units: bigint): number {
  return units >= SHANNONS_PER_CKB ? 2 : 4;
}

/** "383.84": a balance rounded down to everyday precision, with thousands separators. */
export function formatBalanceUnits(units: bigint): string {
  if (units < 0n) throw new RangeError("Amounts are never negative");
  const decimals = balanceDecimals(units);
  const step = 10n ** BigInt(8 - decimals);
  const shown = (units / step) * step;
  const whole = (shown / SHANNONS_PER_CKB).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (shown % SHANNONS_PER_CKB).toString().padStart(8, "0").slice(0, decimals).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

/** "383.84 CKB": a balance with its asset's symbol, rounded down to everyday precision. */
export function formatBalance(units: bigint, asset: AssetId): string {
  return `${formatBalanceUnits(units)} ${ASSET_INFO[asset].symbol}`;
}
