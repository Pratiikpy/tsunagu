import { MAX_HOLD_DAYS, MIN_POCKET_FUNDING_SHANNONS } from "@tsunagu/core";
import { pocketSettings } from "@/lib/server";

/**
 * The numbers and the network the public site states, read from this deployment and from core, so
 * the marketing copy can't drift from the product (ADR-86, ADR-180).
 */
export interface SiteFacts {
  /** Tsunagu's fee on a payment, in percent (1 for 100 basis points). */
  readonly pct: number;
  /** The smallest amount a new pocket is opened with, in whole CKB. */
  readonly minPocket: string;
  readonly maxHoldDays: number;
  /** Whether paying in RUSD is switched on here. */
  readonly rusd: boolean;
  /** One plain sentence on which network this site runs and whether its money is real; null on mainnet. */
  readonly status: string | null;
}

export function networkStatus(network: "dev" | "testnet" | "mainnet"): string | null {
  if (network === "mainnet") return null;
  return network === "dev"
    ? "Running on a local test network. Every amount here is test CKB, not real money."
    : "Running on Fiber's public test network. Every amount here is test CKB, not real money.";
}

export function siteFacts(): SiteFacts {
  return {
    pct: pocketSettings.platformFeeBasisPoints / 100,
    minPocket: (MIN_POCKET_FUNDING_SHANNONS / 100_000_000n).toString(),
    maxHoldDays: MAX_HOLD_DAYS,
    rusd: Boolean(pocketSettings.rusd),
    status: networkStatus(pocketSettings.network),
  };
}
