import { formatCkb } from "./money.js";

/**
 * What a payment is made in. CKB is the chain's own coin; RUSD is Stable++'s xUDT stablecoin,
 * pegged to the US dollar; wBTC is Bitcoin wrapped as an xUDT on CKB, which Fiber's Cross-Chain Hub
 * pays out when a fan pays with Bitcoin Lightning (PLAN 10.1).
 *
 * CKB and RUSD use 8 decimal places in Fiber (an amount in base units, like shannons for CKB). wBTC's
 * base unit is one satoshi (the CCH pays 1 unit per sat), so it has no decimals here and is shown
 * in sats: "50,000 sats".
 */
export const ASSETS = ["ckb", "rusd", "wbtc"] as const;
export type AssetId = (typeof ASSETS)[number];

/** The assets a creator can price a block in. wBTC only ever arrives from a Lightning payment. */
export const PRICE_ASSETS = ["ckb", "rusd"] as const;
export type PriceAssetId = (typeof PRICE_ASSETS)[number];

export interface AssetInfo {
  readonly id: AssetId;
  /** How the amount is labelled everywhere: "12.5 CKB", "3 RUSD", "50,000 sats". */
  readonly symbol: string;
  /** Decimal places of one base unit: 8 for CKB and RUSD, 0 for wBTC (one unit is one sat). */
  readonly decimals: 0 | 8;
  /** The fiat currency a stablecoin is pegged to, or null for a floating asset. */
  readonly peg: "USD" | null;
  /** What a person reads as the asset's name in a sentence ("Bitcoin (wBTC)"). */
  readonly name: string;
}

export const ASSET_INFO: Readonly<Record<AssetId, AssetInfo>> = {
  ckb: { id: "ckb", symbol: "CKB", decimals: 8, peg: null, name: "CKB" },
  rusd: { id: "rusd", symbol: "RUSD", decimals: 8, peg: "USD", name: "RUSD" },
  wbtc: { id: "wbtc", symbol: "sats", decimals: 0, peg: null, name: "Bitcoin (wBTC)" },
};

/** A stored asset id, or CKB for anything missing or unknown (every record before RUSD is CKB). */
export function assetOf(stored: string | null | undefined): AssetId {
  return (ASSETS as readonly string[]).includes(stored ?? "") ? (stored as AssetId) : "ckb";
}

/** A block's stored pricing asset: RUSD or CKB. Anything else, wBTC included, reads as CKB. */
export function priceAssetOf(stored: string | null | undefined): PriceAssetId {
  return stored === "rusd" ? "rusd" : "ckb";
}

/** "50,000": a whole number of base units with thousands separators (for an asset with no decimals). */
export function formatWhole(amount: bigint): string {
  if (amount < 0n) throw new RangeError("Amounts are never negative");
  return amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** "1,234.5" for an amount in base units, without the symbol; whole sats for wBTC. */
export function formatUnits(amount: bigint, asset: AssetId = "ckb"): string {
  return ASSET_INFO[asset].decimals === 0 ? formatWhole(amount) : formatCkb(amount);
}

/** "1,234.5 RUSD", "50,000 sats" ("1 sat" for one): an amount with its asset's symbol. */
export function formatAmount(amount: bigint, asset: AssetId): string {
  if (asset === "wbtc") return `${formatWhole(amount)} ${amount === 1n ? "sat" : "sats"}`;
  return `${formatUnits(amount, asset)} ${ASSET_INFO[asset].symbol}`;
}
