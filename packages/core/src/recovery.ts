/**
 * Lost-phone recovery (ADR-14, ADR-26): when one recovered channel counts as finished.
 *
 * The chain is the authority: `arrived` is what the channel's own settlement transactions paid to
 * the owner's address (never an unrelated deposit). The pocket's own "waiting for on-chain
 * settlement" flag is only consulted for money that was held in a payment, because on testnet it
 * was seen to stay set after the settlement had paid out in full (Fiber v0.11.0-rc2, 7 Dec), so
 * a rule that always required it could never finish.
 */

/** After a hold's expiry, how long the hub gets to settle it before the chain alone decides. */
export const HELD_SETTLE_GRACE_MS = 24 * 3_600_000;

export interface RecoveredChannel {
  /** What the channel's own settlement has paid to the owner so far, in its units. */
  readonly arrived: bigint;
  /** The pocket's free balance at recovery, in the same units. */
  readonly balance: bigint;
  /** Money the pocket had sent into payments that were still held at recovery. */
  readonly held: bigint;
  /** When the last of those holds runs out (ms), if any. */
  readonly heldUntil?: number;
  /** The settlement's own fee may come out of what arrives (CKB); zero for a token. */
  readonly feeAllowance: bigint;
  /** The pocket's side reports its settlement complete (no WAITING_ONCHAIN_SETTLEMENT). */
  readonly sideSettled: boolean;
}

export function recoveryFinished(c: RecoveredChannel, nowMs: number): boolean {
  if (c.arrived + c.feeAllowance < c.balance) return false; // the free balance must be on chain
  if (c.held === 0n) return true; // nothing else can still come back
  if (c.sideSettled) return true; // every held payment resolved (paid onward or returned)
  if (c.arrived + c.feeAllowance >= c.balance + c.held) return true; // the held money came back too
  // The hold ran out long ago and nothing more arrived: it was paid onward (the order filled).
  return c.heldUntil !== undefined && nowMs > c.heldUntil + HELD_SETTLE_GRACE_MS;
}
