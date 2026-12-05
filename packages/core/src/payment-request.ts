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
  /** The operator's `lsp_get_payment_delivery.status` for a payee who is offline. */
  readonly delivery: "Deferred" | "Dispatching" | "InFlight" | null;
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
    if (current === "waiting" && hub.invoice === "Received") {
      return "held";
    }
    return current;
  }
  // current === "open"
  if (hub.invoice === "Received") {
    return "held";
  }
  if (hub.payer === "Failed") {
    return "failed";
  }
  if (hub.invoice === "Expired") {
    return "expired";
  }
  if (hub.payer === "Inflight" && (hub.delivery === "Deferred" || hub.delivery === "Dispatching")) {
    return "waiting";
  }
  return "open";
}
