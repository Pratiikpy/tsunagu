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
  /** On a test network, what one pocket can receive at a time, said plainly; null on mainnet. */
  readonly receiveLimit: string | null;
}

/**
 * The hub adds HUB_AUTO_ACCEPT_SHANNONS to each new pocket (deploy/README.md): the most it can receive
 * at a time. The deploy passes it to the web app; where it isn't set, the line names no figure rather
 * than guess one (ADR-185).
 */
export function receiveLimitLine(network: "dev" | "testnet" | "mainnet", shannons: string | undefined): string | null {
  if (network === "mainnet") return null;
  const raw = shannons?.trim();
  const ckb = raw && /^\d+$/.test(raw) ? BigInt(raw) / 100_000_000n : null;
  const amount = ckb && ckb > 0n ? `up to ${ckb.toLocaleString("en-GB")} CKB` : "only a set amount";
  return `On the test network, a pocket can receive ${amount} at a time. A bigger order needs more room from Tsunagu's hub, so for now a group order's total has to fit within that.`;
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
    receiveLimit: receiveLimitLine(pocketSettings.network, process.env.HUB_AUTO_ACCEPT_SHANNONS),
  };
}
