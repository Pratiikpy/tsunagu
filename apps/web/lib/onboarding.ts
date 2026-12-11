import "server-only";
import { addressPayloadFromString } from "@ckb-ccc/core/advanced";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  claimFaucet, exchangeStatus, faucetRetryAt, GUIDE_READY_SHANNONS, guidePosition, mayClaimFaucet,
  type ExchangeLive, type FaucetResult, type GuideNetwork, type GuidePosition, type MarketTicker,
} from "@tsunagu/core";
import { onboarding, onboardingEvents } from "@tsunagu/db";
import { activePocket } from "./payments";
import { db, decryptToken, gateway, log, pocketSettings } from "./server";

/**
 * The guided start, server side (PLAN 10.2): progress saved per person so they resume where they
 * left, live balance reads from the chain, the testnet faucet, and a record of every step for the
 * operator's drop-off (PLAN 10.3). Our own sentences only reach the screen (ADR-40).
 */

export type GuideEventStep = "started" | "wallet" | "money" | "pocket" | "faucet" | "balance";
export type GuideOutcome = "reached" | "done" | "failed";
export type WalletKind = "joyid" | "test-key" | "dev-funder";

/** On the development chain the dev funder fills every pocket: it stands in for the wallet. */
export const DEV_FUNDER = "dev-funder";

export function guideNetwork(): GuideNetwork {
  return pocketSettings.network;
}

/** Record a step. "reached" and "done" are kept once per person; failures are all kept. Never throws. */
export async function recordStep(userId: string, step: GuideEventStep, outcome: GuideOutcome, detail?: string): Promise<void> {
  try {
    await db.insert(onboardingEvents).values({ userId, step, outcome, network: guideNetwork(), detail: detail?.slice(0, 200) ?? null }).onConflictDoNothing();
  } catch (e) {
    log.error("onboarding_record_failed", { step, outcome, error: String(e) });
  }
}

async function progressRow(userId: string) {
  const [row] = await db.select().from(onboarding).where(eq(onboarding.userId, userId));
  return row ?? null;
}

async function stepDone(userId: string, step: GuideEventStep): Promise<boolean> {
  const [row] = await db.select({ id: onboardingEvents.id }).from(onboardingEvents)
    .where(and(eq(onboardingEvents.userId, userId), eq(onboardingEvents.step, step), eq(onboardingEvents.outcome, "done")));
  return Boolean(row);
}

type Script = { code_hash: string; hash_type: string; args: string };
const HASH_TYPES: Record<number, string> = { 0: "data", 1: "type", 2: "data1", 4: "data2" };

/**
 * The lock script of a full-format CKB address, or null when it is not one for this network
 * (`ckt` on testnet and the dev chain, `ckb` on mainnet). Only the full format is accepted: it is
 * what JoyID and CCC give, and older short formats can't be read without guessing their script.
 */
export function addressScript(address: string, network: GuideNetwork): Script | null {
  if (typeof address !== "string" || address.length > 200) return null;
  try {
    const { prefix, format, payload } = addressPayloadFromString(address);
    if (prefix !== (network === "mainnet" ? "ckb" : "ckt") || format !== 0x00 || payload.length < 33) return null;
    const hashType = HASH_TYPES[payload[32] as number];
    if (!hashType) return null;
    const hex = (bytes: number[]) => `0x${bytes.map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    return { code_hash: hex(payload.slice(0, 32)), hash_type: hashType, args: hex(payload.slice(33)) };
  } catch {
    return null;
  }
}

/** Plain spendable CKB under a lock (no type script, no data), as a wallet counts its balance. */
async function capacityOf(lock: Script): Promise<bigint> {
  const r = (await gateway.ckb("get_cells_capacity", [{
    script: lock, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"], output_data_len_range: ["0x0", "0x1"] },
  }])) as { capacity?: string } | null;
  return r?.capacity ? BigInt(r.capacity) : 0n;
}

/** The dev funder's lock, read from the fixture node (development chain only). */
async function devFunderLock(): Promise<Script | null> {
  if (!gateway.dev) return null;
  const info = (await gateway.dev.nodeInfo()) as { default_funding_lock_script?: Script };
  return info.default_funding_lock_script ?? null;
}

/** How long the guide waits on the chain or the hub before showing what it has (the page polls again). */
const READ_TIMEOUT_MS = 4000;

function withinTime<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took longer than ${READ_TIMEOUT_MS} ms`)), READ_TIMEOUT_MS); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** The wallet's balance read from the chain now, or null when it could not be read in time. */
export async function walletBalance(kind: string | null, address: string | null): Promise<bigint | null> {
  try {
    const lock = kind === "dev-funder" ? await withinTime(devFunderLock(), "dev funder lookup") : address ? addressScript(address, guideNetwork()) : null;
    return lock ? await withinTime(capacityOf(lock), "balance read") : null;
  } catch (e) {
    log.error("onboarding_balance_failed", { error: String(e) });
    return null;
  }
}

/** A failed balance read is recorded at most once in this long per person, not on every poll. */
const BALANCE_FAILURE_EVERY_MS = 10 * 60_000;

async function recordBalanceFailure(userId: string): Promise<void> {
  const [last] = await db.select({ at: onboardingEvents.createdAt }).from(onboardingEvents)
    .where(and(eq(onboardingEvents.userId, userId), eq(onboardingEvents.step, "balance"), eq(onboardingEvents.outcome, "failed")))
    .orderBy(desc(onboardingEvents.createdAt)).limit(1);
  if (last && Date.now() - last.at.getTime() < BALANCE_FAILURE_EVERY_MS) return;
  await recordStep(userId, "balance", "failed", "balance read failed");
}

/** Does this person have an open pocket right now? Asked of the hub with their own token; a pocket with no channel is not open. */
export async function pocketIsOpen(userId: string): Promise<boolean> {
  return (await pocketOpenState(userId)) === "open";
}

/**
 * Whether this person's pocket is open: "open" with a ready channel, "not-open" with no pocket or
 * no ready channel (an opening that failed leaves a pocket row behind), "unknown" when the hub
 * couldn't say in time.
 */
export async function pocketOpenState(userId: string): Promise<"open" | "not-open" | "unknown"> {
  const pocket = await activePocket(userId);
  if (!pocket?.tokenCiphertext) return "not-open";
  try {
    const r = (await withinTime(gateway.tenant("list_channels", [{}], decryptToken(pocket.tokenCiphertext)), "pocket check")) as { channels?: Array<{ state?: { state_name?: string } }> };
    return (r.channels ?? []).some((c) => c.state?.state_name === "ChannelReady") ? "open" : "not-open";
  } catch {
    return "unknown";
  }
}

export interface GuideView {
  readonly network: GuideNetwork;
  readonly position: GuidePosition;
  readonly wallet: { readonly kind: WalletKind; readonly address: string | null } | null;
  /** Shannons, as a string; null when the balance could not be read just now. */
  readonly balance: string | null;
  readonly balanceChecked: boolean;
  readonly ready: string;
  readonly faucet: { readonly claimedAt: string | null; readonly retryAt: string | null } | null;
}

/** Where the person is, from saved progress and live reads; records each step as it is first reached or done. */
export async function guideView(userId: string): Promise<GuideView> {
  const network = guideNetwork();
  const [row, open, moneyDoneBefore] = await Promise.all([progressRow(userId), pocketIsOpen(userId), stepDone(userId, "money")]);
  const wallet = row?.walletKind ? { kind: row.walletKind as WalletKind, address: row.walletKind === "dev-funder" ? null : row.walletAddress } : null;
  // The dev network's test wallet fills the pocket by itself: its balance is the shared funder's, so
  // it is never read (a slow read of that lock left the guide stuck on "Couldn't check yet").
  const fundedByTestWallet = wallet?.kind === "dev-funder";
  const balance = wallet && !open && !fundedByTestWallet ? await walletBalance(wallet.kind, wallet.address) : null;
  const position = guidePosition({ wallet: wallet ? { address: wallet.address ?? DEV_FUNDER } : null, balance, moneyDoneBefore, pocketOpen: open, fundedByTestWallet });
  if (wallet && balance === null && !open && !fundedByTestWallet) await recordBalanceFailure(userId);
  if (fundedByTestWallet || (balance !== null && balance >= GUIDE_READY_SHANNONS)) await recordStep(userId, "money", "done");
  if (position === "money") await recordStep(userId, "money", "reached");
  if (position === "pocket") await recordStep(userId, "pocket", "reached");
  if (position === "done") await recordStep(userId, "pocket", "done");
  const now = new Date();
  return {
    network, position, wallet,
    balance: balance === null ? null : balance.toString(),
    balanceChecked: balance !== null || fundedByTestWallet,
    ready: GUIDE_READY_SHANNONS.toString(),
    faucet: network === "testnet" ? { claimedAt: row?.faucetClaimedAt?.toISOString() ?? null, retryAt: faucetRetryAt(row?.faucetClaimedAt ?? null, now)?.toISOString() ?? null } : null,
  };
}

/**
 * Home's "Set up your pocket" line, from what was saved (no chain read, so Home stays fast): where
 * the guide picks up again for someone who left part-way.
 */
export async function guideResumeNote(userId: string): Promise<string | null> {
  const [row, money] = await Promise.all([progressRow(userId), stepDone(userId, "money")]);
  if (!row?.walletKind) return null;
  return money ? "Carry on: step 3 of 3, open your pocket" : "Carry on: step 2 of 3, get some CKB";
}

/** Save the wallet that will fill the pocket. Returns our sentence when it can't be used. */
export async function saveWallet(userId: string, kind: WalletKind, address: string | null): Promise<string | null> {
  const network = guideNetwork();
  if (kind === "dev-funder" ? network !== "dev" : network === "dev" && kind === "joyid") return "That wallet doesn't work on this network.";
  if (kind === "test-key" && !pocketSettings.testWallet) return "Test wallets aren't available here.";
  if (kind !== "dev-funder" && (!address || !addressScript(address, network))) {
    await recordStep(userId, "wallet", "failed", "address not for this network");
    return network === "mainnet" ? "That wallet address isn't a CKB mainnet address." : "That wallet address isn't a CKB testnet address. Switch your wallet to the testnet and connect it again.";
  }
  const values = { network, walletKind: kind, walletAddress: kind === "dev-funder" ? null : address };
  await db.insert(onboarding).values({ userId, ...values }).onConflictDoUpdate({ target: onboarding.userId, set: values });
  await recordStep(userId, "wallet", "done");
  return null;
}

/** Ask the testnet faucet for this person's wallet, at most once per retry window. */
export async function askFaucet(userId: string): Promise<FaucetResult | { ok: false; reason: "wait" | "not-here" | "no-wallet"; message: string }> {
  if (guideNetwork() !== "testnet") return { ok: false, reason: "not-here", message: "Free test money is only on the CKB testnet." };
  const row = await progressRow(userId);
  if (!row?.walletAddress || row.walletKind === "dev-funder") return { ok: false, reason: "no-wallet", message: "Connect your wallet first, so the money has somewhere to go." };
  const now = new Date();
  if (!mayClaimFaucet(row.faucetClaimedAt, now)) return { ok: false, reason: "wait", message: "Your free test money is on its way. It usually arrives within two minutes." };
  // Claim the slot before asking, so two taps can't both ask.
  const taken = await db.update(onboarding).set({ faucetClaimedAt: now })
    .where(and(eq(onboarding.userId, userId), row.faucetClaimedAt ? eq(onboarding.faucetClaimedAt, row.faucetClaimedAt) : isNull(onboarding.faucetClaimedAt))).returning({ id: onboarding.userId });
  if (taken.length === 0) return { ok: false, reason: "wait", message: "Your free test money is on its way. It usually arrives within two minutes." };
  const result = await claimFaucet(row.walletAddress);
  if (result.ok) {
    await db.update(onboarding).set({ faucetClaimId: result.claimId }).where(eq(onboarding.userId, userId));
    await recordStep(userId, "faucet", "done");
  } else {
    // A failed ask doesn't use up the window: the person may try again straight away.
    await db.update(onboarding).set({ faucetClaimedAt: row.faucetClaimedAt }).where(eq(onboarding.userId, userId));
    await recordStep(userId, "faucet", "failed", result.reason);
  }
  return result;
}

const EXCHANGE_CACHE_MS = 60 * 60_000;
let exchangeCache: { at: number; status: Record<string, ExchangeLive> } | null = null;

/**
 * Whether each listed exchange still trades CKB, from CoinGecko's public market list, read at most
 * once an hour. A failed read says "unknown" for each, never "not trading".
 */
export async function exchangesLive(now = Date.now()): Promise<{ status: Record<string, ExchangeLive>; checkedAt: string | null }> {
  if (exchangeCache && now - exchangeCache.at < EXCHANGE_CACHE_MS) return { status: exchangeCache.status, checkedAt: new Date(exchangeCache.at).toISOString() };
  try {
    const r = await fetch("https://api.coingecko.com/api/v3/coins/nervos-network/tickers", { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`coingecko ${r.status}`);
    const j = (await r.json()) as { tickers?: MarketTicker[] };
    if (!Array.isArray(j.tickers)) throw new Error("coingecko: no tickers");
    exchangeCache = { at: now, status: exchangeStatus(j.tickers) };
    return { status: exchangeCache.status, checkedAt: new Date(now).toISOString() };
  } catch (e) {
    log.error("onboarding_exchanges_failed", { error: String(e) });
    return { status: exchangeStatus(null), checkedAt: null };
  }
}
