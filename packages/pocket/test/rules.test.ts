import { describe, expect, test } from "vitest";
import { displayedBalance, onSignerRefusal, type ChannelView } from "../src/rules.js";

const ch = (o: Partial<ChannelView>): ChannelView => ({ local_balance: "0x64", offered_tlc_balance: "0x0", received_tlc_balance: "0x0", pending_tlcs: [], ...o });

describe("displayed balance (LLD §6.2, T-12)", () => {
  test("is local_balance when nothing is pending", () => {
    expect(displayedBalance(ch({}))).toEqual({ spendable: 100n, onTheWay: 0n, held: 0n });
  });
  test("counts a confirmed refund that Fiber has not folded into local_balance yet", () => {
    const v = ch({ local_balance: "0x5", pending_tlcs: [{ amount: "0x3", payment_hash: "0xaa", status: { Outbound: "RemoveAckConfirmed" } }] });
    expect(displayedBalance(v).spendable).toBe(8n);
  });
  test("an outgoing payment still in flight is shown as on its way, not spendable", () => {
    const v = ch({ local_balance: "0x5", offered_tlc_balance: "0x3", pending_tlcs: [{ amount: "0x3", payment_hash: "0xbb", status: { Outbound: "Committed" } }] });
    expect(displayedBalance(v)).toEqual({ spendable: 5n, onTheWay: 3n, held: 0n });
  });
  test("incoming holds are shown as held, not spendable", () => {
    const v = ch({ local_balance: "0x5", received_tlc_balance: "0x4", pending_tlcs: [{ amount: "0x4", payment_hash: "0xcc", status: { Inbound: "Committed" } }] });
    expect(displayedBalance(v)).toEqual({ spendable: 5n, onTheWay: 0n, held: 4n });
  });
});

describe("what to do when the signer refuses a request (T-1, T-12, T-16)", () => {
  test("the hub removes our outgoing TLC: approve the fulfillment if a preimage exists, else the refund", () => {
    expect(onSignerRefusal("TLC removed without a locally authorized resolution", { preimage: "0x11" })).toEqual({ kind: "approve_fulfillment" });
    expect(onSignerRefusal("TLC removed without a locally authorized resolution", { preimage: null })).toEqual({ kind: "approve_refund" });
  });
  test("an incoming payment we never authorized: accept by hash, then refund (LLD §6.3a)", () => {
    expect(onSignerRefusal("commitment validation: TLC has no local payment authorization", { preimage: null })).toEqual({ kind: "refuse_unauthorized_incoming" });
  });
  test("anything else is not handled automatically", () => {
    expect(onSignerRefusal("new TLC is resolved, expired or outside authorized expiry bounds", { preimage: null })).toEqual({ kind: "stop", reason: "new TLC is resolved, expired or outside authorized expiry bounds" });
  });
});
