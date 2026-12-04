/**
 * Payment request lifecycle (LLD §5.1). The state only moves on what the hub reports,
 * never on what a client claims.
 */

export type PaymentRequestState = "open" | "waiting" | "held" | "paid" | "refunded" | "expired" | "failed";

export interface HubObservation {
  /** `get_invoice.status` for the payee's request. */
  readonly invoice: "Open" | "Received" | "Paid" | "Cancelled" | "Expired";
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
  if (hub.invoice === "Paid") {
    return "paid";
  }
  if (current === "held" || current === "waiting") {
    // Money was committed: it is only "refunded" once the payer's side reads Failed.
    if (hub.payer === "Failed") {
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
