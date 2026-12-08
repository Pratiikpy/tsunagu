import { describe, expect, test } from "vitest";
import { nextPaymentRequestState, type HubObservation, type PaymentRequestState } from "../src/payment-request.js";

const obs = (o: Partial<HubObservation>): HubObservation => ({ invoice: "Open", payer: null, delivery: null, ...o });

describe("payment request state machine (LLD §5.1), driven only by hub reads", () => {
  test("open -> paid when the invoice reads Paid (instant payment)", () => {
    expect(nextPaymentRequestState("open", obs({ invoice: "Paid" }))).toBe("paid");
  });

  test("open -> held when a hold is Received", () => {
    expect(nextPaymentRequestState("open", obs({ invoice: "Received" }))).toBe("held");
  });

  test("open -> waiting while the payer is in flight and the hub defers delivery (payee offline)", () => {
    for (const delivery of ["Deferred", "Dispatching"] as const) {
      expect(nextPaymentRequestState("open", obs({ payer: "Inflight", delivery }))).toBe("waiting");
    }
  });

  test("waiting -> held / paid when the payee comes online", () => {
    expect(nextPaymentRequestState("waiting", obs({ invoice: "Received", payer: "Inflight" }))).toBe("held");
    expect(nextPaymentRequestState("waiting", obs({ invoice: "Paid", payer: "Success" }))).toBe("paid");
  });

  test("refunded only when the payer reads Failed after held or waiting", () => {
    expect(nextPaymentRequestState("held", obs({ invoice: "Cancelled", payer: "Failed" }))).toBe("refunded");
    expect(nextPaymentRequestState("waiting", obs({ payer: "Failed" }))).toBe("refunded");
    // From open, a failed payer is "failed", not "refunded": nothing was ever held.
    expect(nextPaymentRequestState("open", obs({ payer: "Failed" }))).toBe("failed");
  });

  test("open -> expired when the invoice expires unpaid", () => {
    expect(nextPaymentRequestState("open", obs({ invoice: "Expired" }))).toBe("expired");
  });

  test("final states never change, whatever the hub says", () => {
    const finals: PaymentRequestState[] = ["paid", "refunded", "expired", "failed"];
    for (const s of finals) {
      expect(nextPaymentRequestState(s, obs({ invoice: "Open", payer: "Inflight" }))).toBe(s);
      expect(nextPaymentRequestState(s, obs({ invoice: "Paid", payer: "Success" }))).toBe(s);
    }
  });

  test("held never goes back to open or waiting", () => {
    expect(nextPaymentRequestState("held", obs({ invoice: "Open" }))).toBe("held");
    expect(nextPaymentRequestState("held", obs({ invoice: "Received", payer: "Inflight", delivery: "Deferred" }))).toBe("held");
  });

  test("held -> paid when the secret is released", () => {
    expect(nextPaymentRequestState("held", obs({ invoice: "Paid", payer: "Success" }))).toBe("paid");
  });
});

describe("while the creator is away (invoice not read, T-16)", () => {
  test("a held treat shows waiting, then paid from the payer's own record", () => {
    expect(nextPaymentRequestState("open", obs({ invoice: null, payer: "Inflight", delivery: "Deferred" }))).toBe("waiting");
    expect(nextPaymentRequestState("waiting", obs({ invoice: null, payer: "Inflight", delivery: "Deferred" }))).toBe("waiting");
    expect(nextPaymentRequestState("waiting", obs({ invoice: null, payer: "Success", delivery: null }))).toBe("paid");
  });
  test("a treat that came back reads refunded, and nothing moves without evidence", () => {
    expect(nextPaymentRequestState("waiting", obs({ invoice: null, payer: "Failed" }))).toBe("refunded");
    expect(nextPaymentRequestState("open", obs({ invoice: null, payer: null }))).toBe("open");
    expect(nextPaymentRequestState("open", obs({ invoice: null, payer: "Created" }))).toBe("open");
  });
});

describe("the hub gave up delivering to an away payee (delivery Failed)", () => {
  test("a waiting payment the hub could not deliver is refunded, before the payer's pocket signs", () => {
    expect(nextPaymentRequestState("waiting", obs({ invoice: null, payer: "Inflight", delivery: "Failed" }))).toBe("refunded");
    expect(nextPaymentRequestState("waiting", obs({ invoice: null, payer: null, delivery: "Failed" }))).toBe("refunded");
  });
  test("an open request whose delivery failed fails: nothing was ever held for the payee", () => {
    expect(nextPaymentRequestState("open", obs({ invoice: null, payer: "Inflight", delivery: "Failed" }))).toBe("failed");
  });
  test("completion still wins, and a held payment is not moved by a delivery record", () => {
    expect(nextPaymentRequestState("waiting", obs({ invoice: null, payer: "Success", delivery: "Failed" }))).toBe("paid");
    expect(nextPaymentRequestState("held", obs({ invoice: "Received", payer: "Inflight", delivery: "Failed" }))).toBe("held");
  });
});

describe("a cancelled hold (group order closed, T-4/T-5 path)", () => {
  test("held and cancelled by the payee is refunded, even before the payer's pocket signs", () => {
    expect(nextPaymentRequestState("held", obs({ invoice: "Cancelled", payer: "Inflight" }))).toBe("refunded");
    expect(nextPaymentRequestState("waiting", obs({ invoice: "Cancelled", payer: "Inflight" }))).toBe("refunded");
  });
  test("an open request that was cancelled before money moved fails when the payer reads Failed", () => {
    expect(nextPaymentRequestState("open", obs({ invoice: "Cancelled", payer: "Failed" }))).toBe("failed");
  });
});

describe("handed to a pocket that is no longer open (QA area C, finding 1)", () => {
  test("open -> waiting when the hub sent it to an away payee's runtime and it sits in flight there", () => {
    // The hub dispatched it while she still counted as present; her signer then went. The hub's
    // buffer deadline no longer applies to an in-flight delivery, so only her next open lands it.
    expect(nextPaymentRequestState("open", obs({ invoice: null, payer: "Inflight", delivery: "InFlight", payeeAway: true }))).toBe("waiting");
    expect(nextPaymentRequestState("waiting", obs({ invoice: null, payer: "Inflight", delivery: "InFlight", payeeAway: true }))).toBe("waiting");
  });
  test("an in-flight delivery to a payee who is open is simply arriving", () => {
    expect(nextPaymentRequestState("open", obs({ invoice: "Open", payer: "Inflight", delivery: "InFlight", payeeAway: false }))).toBe("open");
    expect(nextPaymentRequestState("open", obs({ invoice: "Open", payer: "Inflight", delivery: "InFlight" }))).toBe("open");
  });
  test("it still lands or goes back on the hub's word", () => {
    expect(nextPaymentRequestState("waiting", obs({ invoice: null, payer: "Success", delivery: "InFlight", payeeAway: true }))).toBe("paid");
    expect(nextPaymentRequestState("waiting", obs({ invoice: null, payer: "Failed", delivery: "InFlight", payeeAway: true }))).toBe("refunded");
  });
});
