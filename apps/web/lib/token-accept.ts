import "server-only";
import { and, count, eq, gt, sql } from "drizzle-orm";
import { hubContributions, pockets } from "@tsunagu/db";
import { DEFAULT_HUB_CONTRIBUTIONS_PER_DAY, HUB_CONTRIBUTION_WINDOW_MS, hubContributionAllowed, pocketFundingRefusal } from "@tsunagu/core";
import { db, gateway, log, pocketSettings, type ChainScript } from "./server";

/**
 * The hub's own tokens on each pocket's token channel (PLAN Phase 9.2, like ADR-23's CKB side).
 *
 * Fiber auto-accepts a token channel with nothing on the acceptor's side (fiber-lib
 * `fiber/network.rs`, ChannelInitializationV2: `funding_amount: 0` for a UDT), so a pocket whose
 * opening the hub auto-accepted could never receive. The hub is therefore configured with no
 * `auto_accept_amount` for the token: the opening waits in its pending list, and this accepts it
 * with `accept_channel` and HUB_POCKET_TOKEN_CONTRIBUTION of the hub's tokens. The hosted opening
 * call waits for that (it is owned by Fiber's actor and resumes when retried), so the acceptance
 * runs beside the pocket's own opening call.
 */

/** The tokens a pocket may hold a channel in: RUSD (Phase 9) and wBTC for Lightning payments (PLAN 10.1). */
export type PocketTokenId = "rusd" | "wbtc";

/** Which of the pocket tokens a type script is on this network, or null for anything else. */
export function pocketTokenOf(script: ChainScript | null | undefined): PocketTokenId | null {
  if (!script) return null;
  if (pocketSettings.rusd && sameScript(script, pocketSettings.rusd)) return "rusd";
  if (pocketSettings.wbtc && sameScript(script, pocketSettings.wbtc)) return "wbtc";
  return null;
}

/** The setting naming the hub's contribution to each pocket channel in a token. */
const CONTRIBUTION_SETTING: Record<PocketTokenId, string> = { rusd: "HUB_POCKET_TOKEN_CONTRIBUTION", wbtc: "HUB_POCKET_WBTC_CONTRIBUTION" };

/**
 * Token base units the hub adds to each pocket token channel (0 turns the contribution off). For
 * wBTC this is a creator's room to receive Lightning payments, in sats.
 */
export function hubTokenContribution(token: PocketTokenId = "rusd"): bigint {
  const name = CONTRIBUTION_SETTING[token];
  const raw = process.env[name]?.trim();
  if (!raw) return 0n;
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be a whole number of token base units`);
  return BigInt(raw);
}

/** The least RUSD a pocket may open a channel with (1 RUSD); the hub adds its own tokens only above it. */
export const MIN_POCKET_TOKEN_FUNDING = 100_000_000n;
/**
 * The least wBTC a pocket opens its Lightning channel with: 1,000 sats. A pocket needs some of the
 * token of its own to open the channel (the hub's contribution is what lets it receive).
 */
export const MIN_POCKET_WBTC_FUNDING = 1_000n;
const MIN_FUNDING: Record<PocketTokenId, bigint> = { rusd: MIN_POCKET_TOKEN_FUNDING, wbtc: MIN_POCKET_WBTC_FUNDING };
const TOO_LITTLE: Record<PocketTokenId, string> = { rusd: "Add at least 1 RUSD.", wbtc: "Add at least 1,000 sats of wBTC." };
const TOKEN_NAME: Record<PocketTokenId, string> = { rusd: "RUSD", wbtc: "wBTC" };

/** States in which a channel no longer holds the hub's tokens on its way to or in use. */
const GONE = new Set(["Closed", "ShuttingDown"]);

/**
 * The pocket's token channels that are live (being opened or ready), from the hub's own records:
 * its open channels with the tenant's key, and its openings not accepted yet. `except` leaves out
 * the opening being decided on.
 */
async function liveTokenChannels(tenantPubkey: string, script: ChainScript, except?: string): Promise<PendingChannel[]> {
  const [open, pending] = await Promise.all([
    gateway.peerChannels(tenantPubkey) as Promise<{ channels: PendingChannel[] }>,
    gateway.pendingChannels() as Promise<{ channels: PendingChannel[] }>,
  ]);
  const seen = new Map<string, PendingChannel>();
  for (const c of [...open.channels, ...pending.channels]) {
    if (c.channel_id === except || GONE.has(c.state.state_name)) continue;
    if (c.pubkey.toLowerCase() !== tenantPubkey.toLowerCase() || !sameScript(c.funding_udt_type_script, script)) continue;
    seen.set(c.channel_id, c);
  }
  return [...seen.values()];
}

async function tenantKey(userId: string, role: "main" | "helper"): Promise<string | null> {
  const [pocket] = await db.select({ tenantId: pockets.tenantId }).from(pockets)
    .where(and(eq(pockets.userId, userId), eq(pockets.role, role), eq(pockets.status, "active")));
  if (!pocket) return null;
  return (await gateway.tenantStatus(pocket.tenantId)).invoice_pubkey;
}

/**
 * Checked before a pocket's opening reaches the hub: a RUSD channel needs at least
 * MIN_POCKET_TOKEN_FUNDING, and a pocket has one RUSD channel at a time. Returns why it is refused,
 * or null when it may go ahead (also for any opening that isn't in RUSD). A retry of an opening in
 * progress is allowed through: only a ready channel refuses here, and acceptTokenOpening refuses a
 * second opening at the moment it would be funded.
 */
export async function refuseTokenOpening(userId: string, role: "main" | "helper", request: unknown): Promise<string | null> {
  const r = request as { funding_udt_type_script?: ChainScript; funding_amount?: unknown } | null;
  const script = r?.funding_udt_type_script;
  const raw = r?.funding_amount;
  const amount = typeof raw === "string" && /^(0x[0-9a-f]+|\d+)$/i.test(raw) ? BigInt(raw) : null;
  // A CKB opening below the hub's minimum would wait at the hub forever (QA area A finding 6: 502
  // after 63 s with the hub's raw text): refused here, before the hub sees it or anything is signed.
  if (!script) return amount !== null ? pocketFundingRefusal(amount) : "That CKB amount isn't valid. Nothing was taken.";
  const token = pocketTokenOf(script);
  if (!token) return pocketSettings.wbtc ? "Only RUSD or wBTC can be added to a pocket." : "Only RUSD can be added to a pocket.";
  if (amount === null) return `That ${TOKEN_NAME[token]} amount isn't valid.`;
  if (amount < MIN_FUNDING[token]) return TOO_LITTLE[token];
  const key = await tenantKey(userId, role);
  if (!key) return null;
  const live = await liveTokenChannels(key, script);
  if (live.some((c) => c.state.state_name === "ChannelReady")) return `Your pocket already holds ${TOKEN_NAME[token]}. Add to it after taking it out, or keep using it.`;
  return null;
}

/** How long to look for the pending opening: the hub's own opening call gives up after 30 s. */
const LOOK_MS = 28_000;
const POLL_MS = 400;

interface PendingChannel {
  channel_id: string;
  pubkey: string;
  is_acceptor: boolean;
  funding_udt_type_script?: ChainScript | null;
  remote_balance: string;
  local_balance: string;
  state: { state_name: string };
}

const sameScript = (a: ChainScript | null | undefined, b: ChainScript | null | undefined) =>
  !!a && !!b && a.code_hash.toLowerCase() === b.code_hash.toLowerCase() && a.hash_type.toLowerCase() === b.hash_type.toLowerCase() && a.args.toLowerCase() === b.args.toLowerCase();

/** The opening this pocket started: inbound to the hub, from the pocket's key, in the token, for its amount. */
export function findOpening(pending: readonly PendingChannel[], tenantPubkey: string, script: ChainScript, amount: bigint): PendingChannel | null {
  return pending.find((c) => c.is_acceptor && c.state.state_name === "NegotiatingFunding" && BigInt(c.local_balance) === 0n
    && c.pubkey.toLowerCase() === tenantPubkey.toLowerCase() && sameScript(c.funding_udt_type_script, script) && BigInt(c.remote_balance) === amount) ?? null;
}

/**
 * Called when a signed-in user's pocket asks the hub to open a channel. For a token opening, find
 * it among the hub's pending channels and accept it with the hub's contribution. Returns the
 * accepted temporary channel id, or null when there was nothing to accept (not a token opening, an
 * opening that is already past acceptance, or a resend of one already accepted).
 */
export async function acceptTokenOpening(userId: string, role: "main" | "helper", request: unknown): Promise<string | null> {
  const r = request as { funding_udt_type_script?: ChainScript; funding_amount?: string } | null;
  const script = r?.funding_udt_type_script;
  if (!script || typeof r?.funding_amount !== "string") return null;
  const token = pocketTokenOf(script);
  if (!token) return null; // the hub refuses other tokens itself
  const contribution = hubTokenContribution(token);
  if (contribution === 0n) log.error("token_opening_unfunded", { token, reason: `${CONTRIBUTION_SETTING[token]} is 0: the pocket can pay but not receive` });
  const amount = BigInt(r.funding_amount);
  // Below the minimum the hub never puts its tokens in (the route refuses it before the hub sees it).
  if (amount < MIN_FUNDING[token]) return null;
  const tenantPubkey = await tenantKey(userId, role);
  if (!tenantPubkey) return null;
  const deadline = Date.now() + LOOK_MS;
  while (Date.now() < deadline) {
    const { channels } = (await gateway.pendingChannels()) as { channels: PendingChannel[] };
    const opening = findOpening(channels, tenantPubkey, script, amount);
    if (opening) {
      // One live channel per token per pocket. Decided under a lock per pocket, so two openings sent at
      // once can't both be funded: the second is left unaccepted (it lapses at the hub after Fiber's
      // funding timeout and the wallet's coins are released), and no hub tokens go into it.
      const accepted = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`token-open:${tenantPubkey}`}))`);
        const others = await liveTokenChannels(tenantPubkey, script, opening.channel_id);
        if (others.length) {
          log.error("token_opening_refused", { reason: `pocket already has a live ${TOKEN_NAME[token]} channel`, temporaryChannelId: opening.channel_id, others: others.map((c) => ({ id: c.channel_id, state: c.state.state_name })) });
          return false;
        }
        const given = contribution > 0n && (await contributionAllowed(tx, userId, token)) ? contribution : 0n;
        if (contribution > 0n && given === 0n) log.error("token_contribution_capped", { token, userId, temporaryChannelId: opening.channel_id });
        const put = await acceptWithContribution(opening.channel_id, given);
        if (put > 0n) {
          await tx.insert(hubContributions).values({ userId, pocketId: await pocketIdOf(userId, role), token, temporaryChannelId: opening.channel_id, amount: put }).onConflictDoNothing();
        }
        return true;
      });
      return accepted ? opening.channel_id : null;
    }
    await new Promise((res) => setTimeout(res, POLL_MS));
  }
  // Not found in time: the opening was already accepted (a resend), or it never reached the hub's
  // pending list while we looked. Logged with what was seen, so a stalled RUSD pocket can be traced.
  const { channels } = (await gateway.pendingChannels().catch(() => ({ channels: [] }))) as { channels: PendingChannel[] };
  const mine = channels.filter((c) => c.pubkey.toLowerCase() === tenantPubkey.toLowerCase());
  log.error("token_opening_not_found", {
    tenantPubkey, amount: amount.toString(), lookedMs: LOOK_MS,
    seen: mine.map((c) => ({ id: c.channel_id, state: c.state.state_name, acceptor: c.is_acceptor, local: c.local_balance, remote: c.remote_balance, token: Boolean(c.funding_udt_type_script) })),
  });
  return null;
}

/** Accept the opening with the hub's contribution; returns what the hub actually put in. */
async function acceptWithContribution(temporaryChannelId: string, contribution: bigint): Promise<bigint> {
  try {
    await gateway.acceptChannel(temporaryChannelId, contribution);
    return contribution;
  } catch (e) {
    if (contribution === 0n) throw e;
    // The hub could not put its tokens in (its wallet ran low): still open the pocket, so the
    // person can pay with it, and say so loudly; it can receive once the hub is topped up and
    // the pocket reopened.
    log.error("token_opening_contribution_failed", { temporaryChannelId, contribution: contribution.toString(), error: String(e) });
    await gateway.acceptChannel(temporaryChannelId, 0n);
    return 0n;
  }
}

/** How many token channels the hub funds per day across everyone (HUB_CONTRIBUTIONS_PER_DAY; ADR-121). */
function contributionsPerDay(): number {
  const raw = process.env.HUB_CONTRIBUTIONS_PER_DAY?.trim();
  return raw && /^\d+$/.test(raw) ? Number(raw) : DEFAULT_HUB_CONTRIBUTIONS_PER_DAY;
}

/**
 * Whether the hub may put its tokens into one more of this account's channels (audit 06, M3): at most
 * HUB_CONTRIBUTIONS_PER_ACCOUNT per token in a month, and the day's total under its cap. Counted
 * under one lock for every account, so a burst of new accounts can't all pass the daily count.
 */
async function contributionAllowed(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], userId: string, token: PocketTokenId): Promise<boolean> {
  // The local dev chain's hub is a throwaway funded by its own fixture, and its test suites open
  // hundreds of pockets a day: the caps guard real networks only.
  if (pocketSettings.devChain) return true;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('hub-contribution'))`);
  const now = Date.now();
  const [mine] = await tx.select({ n: count() }).from(hubContributions)
    .where(and(eq(hubContributions.userId, userId), eq(hubContributions.token, token), gt(hubContributions.createdAt, new Date(now - HUB_CONTRIBUTION_WINDOW_MS))));
  const [day] = await tx.select({ n: count() }).from(hubContributions).where(gt(hubContributions.createdAt, new Date(now - 86_400_000)));
  return hubContributionAllowed({ accountRecent: mine?.n ?? 0, lastDay: day?.n ?? 0, perDay: contributionsPerDay() });
}

async function pocketIdOf(userId: string, role: "main" | "helper"): Promise<string | null> {
  const [p] = await db.select({ id: pockets.id }).from(pockets).where(and(eq(pockets.userId, userId), eq(pockets.role, role), eq(pockets.status, "active")));
  return p?.id ?? null;
}
