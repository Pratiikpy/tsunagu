/**
 * Payment request lifecycle (LLD §5.1). The state only moves on what the hub reports,
 * never on what a client claims.
 */

export type PaymentRequestState = "open" | "waiting" | "held" | "paid" | "refunded" | "expired" | "failed";

export interface HubObservation {
  /**
   * `get_invoice.status` for the payee's request, or null when it was not read: reading it uses the
   * payee's tenant token, which would wake an absent creator's sleeping runtime (T-16).
   */
  readonly invoice: "Open" | "Received" | "Paid" | "Cancelled" | "Expired" | null;
  /** The payer's `get_payment.status`, when the payer is known. */
  readonly payer: "Created" | "Inflight" | "Success" | "Failed" | null;
  /**
   * The operator's `lsp_get_payment_delivery.status` for a payee who is offline. `Failed`: the hub
   * gave up delivering it (its buffer deadline passed, or delivery failed) and resolves the payer's
   * side with a failure (fiber-json-types `LspPaymentDeliveryStatus`).
   */
  readonly delivery: "Deferred" | "Dispatching" | "InFlight" | "Failed" | null;
  /**
   * The payee's pocket was not open when this was read (no signer to take a payment in). With an
   * `InFlight` delivery it means the hub handed the payment to her runtime just before her signer
   * went: the hub's buffer deadline no longer applies, and it lands only when she opens again.
   */
  readonly payeeAway?: boolean;
}

const FINAL: ReadonlySet<PaymentRequestState> = new Set(["paid", "refunded", "expired", "failed"]);

export function isFinal(state: PaymentRequestState): boolean {
  return FINAL.has(state);
}

export function nextPaymentRequestState(current: PaymentRequestState, hub: HubObservation): PaymentRequestState {
  if (isFinal(current)) {
    return current;
  }
  // The payer's payment only succeeds once the payee released the preimage, so either side's
  // record of completion is enough.
  if (hub.invoice === "Paid" || hub.payer === "Success") {
    return "paid";
  }
  if (current === "held" || current === "waiting") {
    // Money was committed. It is refunded once the payer's side reads Failed, or once the payee's
    // invoice is Cancelled: after that the payee can never take it, and the hub returns it to the
    // payer (whose pocket signs the last step whenever it next opens).
    if (hub.payer === "Failed" || hub.invoice === "Cancelled") {
      return "refunded";
    }
    // Waiting at the hub, which gave up delivering it: it can never reach the payee now.
    if (current === "waiting" && hub.delivery === "Failed") {
      return "refunded";
    }
    if (current === "waiting" && hub.invoice === "Received") {
      return "held";
    }
    return current;
  }
  // current === "open"
  if (hub.invoice === "Received") {
    return "held";
  }
  if (hub.payer === "Failed" || hub.delivery === "Failed") {
    return "failed";
  }
  if (hub.invoice === "Expired") {
    return "expired";
  }
  if (hub.payer === "Inflight" && (hub.delivery === "Deferred" || hub.delivery === "Dispatching")) {
    return "waiting";
  }
  // Handed to her runtime, but her pocket is not open to sign it in: it waits for her like any
  // other, and her accepting it (opening her pocket) is what lands it (QA area C, finding 1).
  if (hub.payer === "Inflight" && hub.delivery === "InFlight" && hub.payeeAway === true) {
    return "waiting";
  }
  return "open";
}
