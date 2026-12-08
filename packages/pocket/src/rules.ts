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
 * What the user can spend, and what is under way, from the pocket's channel as Fiber v0.11.0-rc2
 * reports it. Fiber keeps an outgoing payment inside `local_balance` until it is paid: the balance
 * drops only when an offered TLC is removed as fulfilled (fiber-lib `channel.rs`
 * `remove_tlc_with_reason`), and a refunded one never left it. `offered_tlc_balance` counts the
 * outgoing payments not refunded (fiber-lib `get_inflight_offered_tlcs`). So what can be spent is
 * `local_balance − offered_tlc_balance`; a refund is spendable as soon as it is confirmed, and is
 * counted once. (An earlier rule added confirmed refunds on top of `local_balance`, which counted
 * them twice until the TLC left the list: 384 shown against 382 on the hub, 7 Dec.) Incoming
 * payments are not in `local_balance` until they are collected, so they show as held.
 */
export function displayedBalance(channel: ChannelView): DisplayedBalance {
  const local = BigInt(channel.local_balance);
  const onTheWay = BigInt(channel.offered_tlc_balance);
  return {
    spendable: local > onTheWay ? local - onTheWay : 0n,
    onTheWay,
    held: BigInt(channel.received_tlc_balance),
  };
}

/**
 * TLC states in which the payment is still moving: offered or received and not yet removed (Fiber
 * v0.11.0-rc2, fiber-types `channel.rs` OutboundTlcStatus / InboundTlcStatus). In every other state
 * the payment's outcome is decided and its removal sent: RemoteRemoved, RemoveWaitPrevAck,
 * RemoveWaitAck, LocalRemoved, RemoveAckConfirmed. Fiber keeps such a TLC in the channel's list until
 * a later commitment round cleans it up (`clean_up_failed_tlcs`), and the hub can show a refunded
 * hold as `{"Inbound":"LocalRemoved"}` for hours (QA area A, 8 Dec: take-out and add money were
 * refused for 7 minutes after a refund, until another payment ran a round). Fiber itself waits for
 * those last acknowledgements before it closes (`progress_close_v2`, `any_tlc_pending`), so a
 * take-out with only decided payments left finishes once the pocket signs that round.
 */
const MOVING_OUTBOUND = new Set(["LocalAnnounced", "Committed"]);
const MOVING_INBOUND = new Set(["RemoteAnnounced", "AnnounceWaitPrevAck", "AnnounceWaitAck", "Committed"]);

/** Is this payment still moving through the channel (not yet decided)? Unknown states count as moving. */
export function isMoving(tlc: PendingTlcView): boolean {
  const { Outbound, Inbound } = tlc.status;
  if (Outbound !== undefined) return MOVING_OUTBOUND.has(Outbound) || !KNOWN_OUTBOUND.has(Outbound);
  if (Inbound !== undefined) return MOVING_INBOUND.has(Inbound) || !KNOWN_INBOUND.has(Inbound);
  return true;
}
const KNOWN_OUTBOUND = new Set([...MOVING_OUTBOUND, "RemoteRemoved", "RemoveWaitPrevAck", "RemoveWaitAck", "RemoveAckConfirmed"]);
const KNOWN_INBOUND = new Set([...MOVING_INBOUND, "LocalRemoved", "RemoveAckConfirmed"]);
/**
 * Incoming TLC states the signer has already accepted: a payment in one of these was authorized when
 * it arrived, so it is never authorized again. Any other (or unknown) state may still be arriving.
 */
export const SETTLED_INBOUND: ReadonlySet<string> = new Set(["Committed", "LocalRemoved", "RemoveAckConfirmed"]);

/** The payments still moving through a channel: what blocks taking money out or adding money. */
export function movingPayments(channel: Pick<ChannelView, "pending_tlcs"> | null | undefined): readonly PendingTlcView[] {
  return (channel?.pending_tlcs ?? []).filter(isMoving);
}

export type RefusalAction =
  | { readonly kind: "resolve_removals"; readonly removals: readonly Removal[] }
  | { readonly kind: "record_proven_payouts" }
  | { readonly kind: "refuse_unauthorized_incoming" }
  | { readonly kind: "stop"; readonly reason: string };

/** A TLC the proposed commitment removes, and the outcome its balances imply (from the signer). */
export interface Removal {
  readonly paymentHash: string;
  readonly outcome: "fulfilled" | "refunded" | "unknown";
}

/** How the pocket answers one removal of its own outgoing payment. */
export type RemovalDecision = "approve_fulfillment" | "approve_refund" | "wait";

/**
 * The signer refuses to sign until the pocket has decided an outcome locally, and names exactly
 * the TLCs the proposed commitment removes. Only those are decided, never another live payment:
 * deciding every pending payment approved a refund for a hold that was later paid, after which
 * no commitment could be signed (7 Dec). An incoming TLC nobody authorized is accepted by hash
 * and refunded (T-12, LLD §6.3a).
 */
export function onSignerRefusal(message: string): RefusalAction {
  if (message.includes("without a locally authorized resolution")) {
    const removals: Removal[] = [];
    for (const m of message.matchAll(/(0x[0-9a-f]{64}) (fulfilled|refunded|unknown)/g)) {
      removals.push({ paymentHash: m[1] as string, outcome: m[2] as Removal["outcome"] });
    }
    return { kind: "resolve_removals", removals };
  }
  if (message.includes("TLC has no local payment authorization")) {
    return { kind: "refuse_unauthorized_incoming" };
  }
  // A pocket that approved a refund for a payment that was then paid (before 7 Dec) can't sign
  // until the payout is recorded: record it for every outgoing payment the hub shows as paid
  // (its preimage proves it); the signer accepts that only while no refund was ever signed.
  if (message.includes("balances do not match authorized TLC transitions")) {
    return { kind: "record_proven_payouts" };
  }
  return { kind: "stop", reason: message.replace(/^.*commitment validation: /, "") };
}

/**
 * One removal of our outgoing payment. A refund gives the money back to this pocket, so it is
 * approved as soon as the commitment shows it. A payout needs the payee's preimage, which the hub
 * reports once it has it; until then the pocket waits and asks again, and it never guesses a
 * refund for a payment that may have been paid (T-1, T-16).
 */
export function decideRemoval(removal: Removal, preimage: string | null): RemovalDecision {
  if (removal.outcome === "refunded") return "approve_refund";
  return preimage ? "approve_fulfillment" : "wait";
}

/**
 * The part of a channel's funding that Fiber keeps aside for the closing cell (its occupied
 * capacity, which depends on the shutdown script). Measured, not assumed: funding minus every
 * balance in the channel. Null when the funding amount is unknown.
 */
export function channelReserve(fundingShannons: bigint | null, channel: ChannelView): bigint | null {
  if (fundingShannons === null) return null;
  // Payments in flight are inside the two balances already (see displayedBalance).
  const inChannel = BigInt(channel.local_balance) + BigInt(channel.remote_balance ?? "0");
  const reserve = fundingShannons - inChannel;
  return reserve >= 0n ? reserve : null;
}
