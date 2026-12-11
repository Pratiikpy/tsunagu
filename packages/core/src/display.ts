import { ASSET_INFO, formatAmount, type AssetId } from "./assets.js";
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

/**
 * A price as a person reads it before paying: exact when it has at most two decimals ("5",
 * "100,000"), else rounded to the nearest hundredth and marked approximate ("≈ 49.02"). A price
 * set in local money converts to eight decimals; the exact amount is still what is charged, shown
 * in the payment's breakdown and kept on the receipt (QA area C: "49.02297217 CKB" on a button).
 */
export function formatPriceUnits(units: bigint): { text: string; exact: boolean } {
  if (units < 0n) throw new RangeError("Amounts are never negative");
  const step = 10n ** 6n;
  if (units % step === 0n) return { text: groupedUnits(units), exact: true };
  const rounded = ((units + step / 2n) / step) * step;
  return { text: `≈ ${groupedUnits(rounded === 0n ? step : rounded)}`, exact: false };
}

/** "≈ 49.02 CKB" or "5 CKB": formatPriceUnits with its asset's symbol. */
export function formatPrice(units: bigint, asset: AssetId): string {
  // Sats are whole: a price in sats is always exact.
  if (ASSET_INFO[asset].decimals === 0) return formatAmount(units, asset);
  return `${formatPriceUnits(units).text} ${ASSET_INFO[asset].symbol}`;
}

function groupedUnits(units: bigint): string {
  const whole = (units / SHANNONS_PER_CKB).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (units % SHANNONS_PER_CKB).toString().padStart(8, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

/** "383.84 CKB": a balance with its asset's symbol, rounded down to everyday precision. */
export function formatBalance(units: bigint, asset: AssetId): string {
  if (ASSET_INFO[asset].decimals === 0) return formatAmount(units, asset);
  return `${formatBalanceUnits(units)} ${ASSET_INFO[asset].symbol}`;
}

/**
 * Rounds an amount up to the hundredth a balance is shown in (0.01 of a unit), for "you need X more":
 * a shortfall is never shown smaller than it is, and never as eight decimals (fan audit F-12).
 */
export function roundUpToCent(units: bigint): bigint {
  if (units <= 0n) return 0n;
  const cent = SHANNONS_PER_CKB / 100n;
  return ((units + cent - 1n) / cent) * cent;
}
