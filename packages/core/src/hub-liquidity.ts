/**
 * How much of the hub's own CKB goes into a new pocket's channel (audit 09 P2-5, ADR-156).
 *
 * The hub's side of a pocket channel is that pocket's room to receive. Fiber's auto-accept puts one
 * fixed amount into every opening (rc2 `auto_accept_channel_ckb_funding_amount`), which gave every
 * 200 CKB pocket 1,000 CKB of the hub's, fans who only pay included: a 5:1 lock-up per sign-up. The
 * hub instead accepts each opening itself, by what the pocket is for:
 * - a creator's pocket (and the helper that receives for her) gets room to be paid, at most twice
 *   what she put in and never more than CREATOR_MAX;
 * - a fan's pocket gets enough to take a refund-free share or a settle-up, at most what they put in
 *   and never more than FAN_MAX.
 * Every amount is either 0 or at least MIN_SIDE: a side below Fiber's per-side reserve (100 CKB, 99
 * for the commitment cell and 1 for the close fee) could never send anything.
 */
import { SHANNONS_PER_CKB } from "./money.js";

export type PocketUse = "creator" | "helper" | "fan";

export const HUB_CREATOR_MAX_SHANNONS = 1_000n * SHANNONS_PER_CKB;
export const HUB_FAN_MAX_SHANNONS = 200n * SHANNONS_PER_CKB;
/** The smallest non-zero side: Fiber's reserve plus 100 CKB of room. */
export const HUB_MIN_SIDE_SHANNONS = 200n * SHANNONS_PER_CKB;

export interface HubLiquidityLimits {
  readonly creatorMax: bigint;
  readonly fanMax: bigint;
}

export const DEFAULT_HUB_LIQUIDITY: HubLiquidityLimits = { creatorMax: HUB_CREATOR_MAX_SHANNONS, fanMax: HUB_FAN_MAX_SHANNONS };

/** The hub's contribution to a pocket channel the pocket funds with `pocketFunding` shannons. */
export function hubCkbContribution(use: PocketUse, pocketFunding: bigint, limits: HubLiquidityLimits = DEFAULT_HUB_LIQUIDITY): bigint {
  if (pocketFunding <= 0n) return 0n;
  const wanted = use === "fan" ? (pocketFunding < limits.fanMax ? pocketFunding : limits.fanMax)
    : (2n * pocketFunding < limits.creatorMax ? 2n * pocketFunding : limits.creatorMax);
  if (wanted <= 0n) return 0n;
  return wanted < HUB_MIN_SIDE_SHANNONS ? HUB_MIN_SIDE_SHANNONS : wanted;
}

/** Limits from settings in whole CKB (HUB_POCKET_CREATOR_MAX_CKB, HUB_POCKET_FAN_MAX_CKB); bad values keep the defaults. */
export function hubLiquidityLimits(env: Readonly<Record<string, string | undefined>>): HubLiquidityLimits {
  const ckb = (v: string | undefined, fallback: bigint) => (v && /^\d+$/.test(v) ? BigInt(v) * SHANNONS_PER_CKB : fallback);
  return { creatorMax: ckb(env.HUB_POCKET_CREATOR_MAX_CKB, HUB_CREATOR_MAX_SHANNONS), fanMax: ckb(env.HUB_POCKET_FAN_MAX_CKB, HUB_FAN_MAX_SHANNONS) };
}

/**
 * What the hub can still send into one pocket channel, from the pocket's own view of it (audit 09
 * follow-up, creator audit #3). Fiber keeps a payment the hub has sent but the pocket not yet taken
 * (a held order share, a question waiting for its answer) inside the hub's balance until it is
 * fulfilled (fiber-lib `channel.rs`: `to_local_amount` drops only on removal as fulfilled), so the
 * pocket's `remote_balance` still counts it. The hub's path-finding does not: it subtracts every
 * payment in flight on the channel (`graph.rs` `check_channel_amount_and_expiry`, outbound liquidity
 * less `sent_amount`). Counting the held payments here keeps a payment that can't be delivered from
 * being accepted: before, a second 99 CKB share was admitted against 137.66 CKB while 99 CKB were
 * already held, and the hub retried it 3,298 times with "no path found" until it went back.
 */
export function hubSendRoom(channel: { readonly remote_balance: string; readonly received_tlc_balance?: string | null }): bigint {
  const room = BigInt(channel.remote_balance) - BigInt(channel.received_tlc_balance ?? "0x0");
  return room > 0n ? room : 0n;
}
