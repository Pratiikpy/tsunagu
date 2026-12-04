/** Decision rules the pocket follows around its signer, each taken from a recorded test. */

export interface PendingTlcView {
  readonly amount: string;
  readonly payment_hash: string;
  readonly status: { Outbound?: string; Inbound?: string };
}

export interface ChannelView {
  readonly local_balance: string;
  readonly remote_balance?: string;
  readonly offered_tlc_balance: string;
  readonly received_tlc_balance: string;
  readonly pending_tlcs?: readonly PendingTlcView[];
}

export interface DisplayedBalance {
  /** What the user can spend now. */
  readonly spendable: bigint;
  /** Outgoing payments not yet settled. */
  readonly onTheWay: bigint;
  /** Incoming payments waiting (holds), not yet the user's. */
  readonly held: bigint;
}

/**
 * Fiber folds a confirmed refund into `local_balance` only at the next commitment update; until
 * then the TLC reads `Outbound: RemoveAckConfirmed` with nothing offered (T-12). The user must
 * never see that money as missing.
 */
export function displayedBalance(channel: ChannelView): DisplayedBalance {
  const refundedNotFolded = (channel.pending_tlcs ?? [])
    .filter((t) => t.status.Outbound === "RemoveAckConfirmed")
    .reduce((sum, t) => sum + BigInt(t.amount), 0n);
  return {
    spendable: BigInt(channel.local_balance) + refundedNotFolded,
    onTheWay: BigInt(channel.offered_tlc_balance),
    held: BigInt(channel.received_tlc_balance),
  };
}

export type RefusalAction =
  | { readonly kind: "approve_fulfillment" }
  | { readonly kind: "approve_refund" }
  | { readonly kind: "refuse_unauthorized_incoming" }
  | { readonly kind: "stop"; readonly reason: string };

/**
 * The signer refuses to sign until the pocket has decided an outcome locally. The pocket
 * decides from what the hub reports, never from a guess:
 * - our outgoing TLC is being removed: fulfilled if the payee's preimage is known (T-1),
 *   refunded otherwise (T-16); the SDK never lets a refund override a fulfillment;
 * - an incoming TLC nobody authorized: accept it by hash and refund it (T-12, LLD §6.3a).
 */
export function onSignerRefusal(message: string, payment: { readonly preimage: string | null }): RefusalAction {
  if (message.includes("without a locally authorized resolution")) {
    return payment.preimage ? { kind: "approve_fulfillment" } : { kind: "approve_refund" };
  }
  if (message.includes("TLC has no local payment authorization")) {
    return { kind: "refuse_unauthorized_incoming" };
  }
  return { kind: "stop", reason: message.replace(/^.*commitment validation: /, "") };
}

/**
 * The part of a channel's funding that Fiber keeps aside for the closing cell (its occupied
 * capacity, which depends on the shutdown script). Measured, not assumed: funding minus every
 * balance in the channel. Null when the funding amount is unknown.
 */
export function channelReserve(fundingShannons: bigint | null, channel: ChannelView): bigint | null {
  if (fundingShannons === null) return null;
  const inChannel = BigInt(channel.local_balance) + BigInt(channel.remote_balance ?? "0")
    + BigInt(channel.offered_tlc_balance) + BigInt(channel.received_tlc_balance);
  const reserve = fundingShannons - inChannel;
  return reserve >= 0n ? reserve : null;
}
