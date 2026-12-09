import { type AssetId } from "./assets.js";
import { SHANNONS_PER_CKB } from "./money.js";

/**
 * Supporter levels on a creator's thank-you wall. A level comes from what someone has paid this
 * creator in public (payments with a public note), so the wall never reveals private payments.
 */
export interface SupporterLevel {
  readonly key: "friend" | "regular" | "champion" | "patron";
  readonly name: string;
  /** A short Japanese tag, in the app's sticker style. */
  readonly jp: string;
  /** The least public total for this level, in shannons. */
  readonly min: bigint;
}

export const SUPPORTER_LEVELS: readonly SupporterLevel[] = [
  { key: "patron", name: "Patron", jp: "大旦那", min: 1000n * SHANNONS_PER_CKB },
  { key: "champion", name: "Champion", jp: "応援団", min: 200n * SHANNONS_PER_CKB },
  { key: "regular", name: "Regular", jp: "常連", min: 50n * SHANNONS_PER_CKB },
  { key: "friend", name: "Friend", jp: "なかま", min: 0n },
];

/** The level for a public total (shannons). Negative totals are not possible and count as zero. */
export function supporterLevel(totalShannons: bigint): SupporterLevel {
  const total = totalShannons < 0n ? 0n : totalShannons;
  return SUPPORTER_LEVELS.find((l) => total >= l.min) as SupporterLevel;
}

/** Scale for turning a floating rate into an integer before dividing amounts by it. */
const RATE_SCALE = 1_000_000_000_000n;

/** The dollar price of one CKB stored in a payment's quote, or null when it has none that is usable. */
export function usdPerCkbOf(quote: unknown): number | null {
  const perCkb = (quote as { perCkb?: unknown } | null | undefined)?.perCkb;
  const usd = (perCkb as { usd?: unknown } | null | undefined)?.usd;
  return typeof usd === "number" && Number.isFinite(usd) && usd > 0 ? usd : null;
}

/**
 * An amount's value in shannons of CKB, for supporter levels (whose thresholds are in CKB). CKB
 * counts as itself. RUSD is a dollar, so it counts as rusd / (dollars per CKB), at the rate in
 * effect when it was paid. Null when RUSD has no usable rate. Integer arithmetic throughout; the
 * result rounds down.
 */
export function ckbEquivalent(amount: bigint, asset: AssetId, usdPerCkb: number | null | undefined, usdPerBtc?: number | null): bigint | null {
  if (asset === "ckb") return amount;
  if (typeof usdPerCkb !== "number" || !Number.isFinite(usdPerCkb) || usdPerCkb <= 0) return null;
  const scaled = BigInt(Math.round(usdPerCkb * Number(RATE_SCALE)));
  if (scaled <= 0n) return null;
  if (asset === "rusd") return (amount * RATE_SCALE) / scaled;
  // wBTC in sats: its dollars are sats x (dollars per BTC) / 1e8, which in shannons is sats x (dollars per BTC) / (dollars per CKB).
  if (typeof usdPerBtc !== "number" || !Number.isFinite(usdPerBtc) || usdPerBtc <= 0) return null;
  const btcScaled = BigInt(Math.round(usdPerBtc * Number(RATE_SCALE)));
  return (amount * btcScaled) / scaled;
}

export interface SupporterPayment {
  readonly asset: AssetId;
  /** Base units, including the platform fee: what the supporter paid. */
  readonly amount: bigint;
  /** Dollars per CKB when it was paid (from `usdPerCkbOf`), or null when no quote was stored. */
  readonly usdPerCkb: number | null;
  /** Dollars per BTC when it was paid, for a payment in wBTC; null or absent otherwise. */
  readonly usdPerBtc?: number | null;
}

/**
 * A supporter's total in CKB for their level. RUSD counts at its own payment's stored rate; with
 * none stored it counts at `fallbackUsdPerCkb` (the current rate). With no rate at all it is left
 * out of the level, and `uncounted` says how many payments were.
 */
export function supporterTotal(payments: readonly SupporterPayment[], fallbackUsdPerCkb: number | null | undefined = null): { total: bigint; uncounted: number } {
  let total = 0n;
  let uncounted = 0;
  for (const p of payments) {
    const eq = ckbEquivalent(p.amount, p.asset, p.usdPerCkb ?? fallbackUsdPerCkb, p.usdPerBtc);
    if (eq === null) uncounted++;
    else total += eq;
  }
  return { total, uncounted };
}
