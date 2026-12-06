import { formatCkb } from "./money.js";

/**
 * What a payment is made in. CKB is the chain's own coin; RUSD is Stable++'s xUDT stablecoin,
 * pegged to the US dollar. Both use 8 decimal places in Fiber (an amount in base units, like
 * shannons for CKB), so the same arithmetic and formatting serve both.
 */
export const ASSETS = ["ckb", "rusd"] as const;
export type AssetId = (typeof ASSETS)[number];

export interface AssetInfo {
  readonly id: AssetId;
  /** How the amount is labelled everywhere: "12.5 CKB", "3 RUSD". */
  readonly symbol: string;
  readonly decimals: 8;
  /** The fiat currency a stablecoin is pegged to, or null for a floating asset. */
  readonly peg: "USD" | null;
}

export const ASSET_INFO: Readonly<Record<AssetId, AssetInfo>> = {
  ckb: { id: "ckb", symbol: "CKB", decimals: 8, peg: null },
  rusd: { id: "rusd", symbol: "RUSD", decimals: 8, peg: "USD" },
};

/** A stored asset id, or CKB for anything missing or unknown (every record before RUSD is CKB). */
export function assetOf(stored: string | null | undefined): AssetId {
  return (ASSETS as readonly string[]).includes(stored ?? "") ? (stored as AssetId) : "ckb";
}

/** "1,234.5" for an amount in base units, without the symbol. */
export function formatUnits(amount: bigint): string {
  return formatCkb(amount);
}

/** "1,234.5 RUSD": an amount with its asset's symbol. */
export function formatAmount(amount: bigint, asset: AssetId): string {
  return `${formatUnits(amount)} ${ASSET_INFO[asset].symbol}`;
}
