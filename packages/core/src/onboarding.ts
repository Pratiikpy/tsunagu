import { APP_ROUTE_SEGMENTS } from "./app-routes.js";
import { MIN_POCKET_FUNDING_SHANNONS, SHANNONS_PER_CKB } from "./money.js";

/**
 * The hook into "Pay with Lightning" (PLAN 10.1) for someone with no CKB: when the guide was opened
 * from a creator's page (`next` = /handle or /handle/...), their treat checkout with the Lightning
 * option chosen (`?pay=lightning`). Null when the guide wasn't opened from a creator's page; the
 * screen then says where to find Lightning instead of linking. This is the one place the link is
 * made: the Lightning checkout honours `pay=lightning` on the treat page.
 */
export function lightningPayHref(next: string | null | undefined): string | null {
  const m = typeof next === "string" ? /^\/([a-z0-9_]{3,30})(?:[/?#]|$)/.exec(next) : null;
  if (!m) return null;
  const handle = m[1] as string;
  return APP_ROUTE_SEGMENTS.includes(handle) ? null : `/${handle}/treat?pay=lightning`;
}

/**
 * The guided start (PLAN 10.2) for someone with no crypto: make a wallet, get CKB into it, open
 * the pocket. Pure step logic, shared by the server (which saves progress) and the screen.
 */

export type GuideNetwork = "dev" | "testnet" | "mainnet";
export const GUIDE_STEPS = ["wallet", "money", "pocket"] as const;
export type GuideStep = (typeof GUIDE_STEPS)[number];
export type GuidePosition = GuideStep | "done";
export type StepState = "done" | "current" | "todo";

/**
 * What a wallet keeps back when it fills a pocket: its change comes back as a new cell, which must
 * hold its own occupied capacity (61 CKB for a standard lock, 63 for a JoyID lock with its 22-byte
 * args), plus the funding fee. 65 CKB covers both lock types with room for the fee.
 */
export const WALLET_KEEPS_SHANNONS = 65n * SHANNONS_PER_CKB;

/** A wallet holding at least this can fill the smallest pocket (ADR-48) and keep its change. */
export const GUIDE_READY_SHANNONS = MIN_POCKET_FUNDING_SHANNONS + WALLET_KEEPS_SHANNONS;

/** How much the testnet faucet sends per claim: the smaller of its two offers (10,000 or 100,000 CKB). */
export const FAUCET_CLAIM_CKB = 10_000;

/**
 * After a claim, the faucet is asked again only once this much time has passed with the money
 * still not there. The faucet usually sends within two minutes (measured on 9 Dec: 10,000 CKB
 * reached a JoyID testnet address in under two minutes).
 */
export const FAUCET_RETRY_MS = 10 * 60_000;

export interface GuideFacts {
  /** The wallet that will fill the pocket, once the person has one. */
  readonly wallet: { readonly address: string } | null;
  /** Spendable CKB in that wallet, in shannons; null when it could not be read just now. */
  readonly balance: bigint | null;
  /** The money step was finished before (recorded), so an unreadable balance doesn't send them back. */
  readonly moneyDoneBefore: boolean;
  /** The person already has an open pocket. */
  readonly pocketOpen: boolean;
  /**
   * The dev network's test wallet fills the pocket itself, so there is nothing to get first: its
   * balance is the shared funder's, not the person's, and waiting on it was a dead end (creator audit P1-9).
   */
  readonly fundedByTestWallet?: boolean;
}

/** The step the person is on. An open pocket ends the guide, however it was opened. */
export function guidePosition(f: GuideFacts): GuidePosition {
  if (f.pocketOpen) return "done";
  if (!f.wallet) return "wallet";
  if (f.fundedByTestWallet) return "pocket";
  if (f.balance === null) return f.moneyDoneBefore ? "pocket" : "money";
  return f.balance >= GUIDE_READY_SHANNONS ? "pocket" : "money";
}

/** Each step's state for the step list. */
export function guideSteps(position: GuidePosition): Array<{ step: GuideStep; state: StepState }> {
  const at = position === "done" ? GUIDE_STEPS.length : GUIDE_STEPS.indexOf(position);
  return GUIDE_STEPS.map((step, i) => ({ step, state: i < at ? "done" : i === at ? "current" : "todo" }));
}

/** "Step 2 of 3", for the step the person is on; null once the guide is done. */
export function guideStepNumber(position: GuidePosition): number | null {
  return position === "done" ? null : GUIDE_STEPS.indexOf(position) + 1;
}

/** How much more CKB the wallet needs before a pocket can be filled (0 when it has enough). */
export function guideShortfall(balance: bigint): bigint {
  return balance >= GUIDE_READY_SHANNONS ? 0n : GUIDE_READY_SHANNONS - balance;
}

/** The pocket sizes this wallet can fill, keeping its change: from `choices`, in order. */
export function fillableChoices(balance: bigint, choices: readonly bigint[]): bigint[] {
  return choices.filter((c) => c >= MIN_POCKET_FUNDING_SHANNONS && c + WALLET_KEEPS_SHANNONS <= balance);
}

/** Whether the faucet may be asked now: never asked, or asked long enough ago that it should have sent. */
export function mayClaimFaucet(lastClaimAt: Date | null, now: Date): boolean {
  return lastClaimAt === null || now.getTime() - lastClaimAt.getTime() >= FAUCET_RETRY_MS;
}

/** When the faucet may be asked again, or null when it may be asked now. */
export function faucetRetryAt(lastClaimAt: Date | null, now: Date): Date | null {
  return mayClaimFaucet(lastClaimAt, now) || lastClaimAt === null ? null : new Date(lastClaimAt.getTime() + FAUCET_RETRY_MS);
}

export interface GuideFunnelCounts {
  readonly signedUp: number;
  readonly started: number;
  readonly wallet: number;
  readonly money: number;
  readonly pocket: number;
}

export interface FunnelStep {
  readonly key: keyof GuideFunnelCounts;
  readonly n: number;
  /** Share of the step before that reached this one; null for the first step or when the step before had nobody. */
  readonly fromPrevious: number | null;
  /** People the step before had who did not reach this one. */
  readonly lost: number;
}

/**
 * The guided start as a funnel: each step with how many of the step before reached it. A later
 * count larger than an earlier one (someone who opened a pocket without the guide is not counted
 * by the caller, but a bad input could still do it) is capped at the earlier count, so drop-off is
 * never negative.
 */
export function guideFunnel(c: GuideFunnelCounts): FunnelStep[] {
  const keys: Array<keyof GuideFunnelCounts> = ["signedUp", "started", "wallet", "money", "pocket"];
  const out: FunnelStep[] = [];
  let before: number | null = null;
  for (const key of keys) {
    const raw = Math.max(0, Math.floor(c[key]));
    const n: number = before === null ? raw : Math.min(raw, before);
    out.push({ key, n, fromPrevious: before === null || before === 0 ? null : n / before, lost: before === null ? 0 : before - n });
    before = n;
  }
  return out;
}
