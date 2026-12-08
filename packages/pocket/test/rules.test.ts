import { describe, expect, test } from "vitest";
import { channelReserve, decideRemoval, displayedBalance, isMoving, movingPayments, onSignerRefusal, type ChannelView } from "../src/rules.js";

const ch = (o: Partial<ChannelView>): ChannelView => ({ local_balance: "0x64", offered_tlc_balance: "0x0", received_tlc_balance: "0x0", pending_tlcs: [], ...o });

describe("displayed balance (LLD §6.2; Fiber v0.11.0-rc2 balances)", () => {
  test("is local_balance when nothing is pending", () => {
    expect(displayedBalance(ch({}))).toEqual({ spendable: 100n, onTheWay: 0n, held: 0n });
  });
  test("an outgoing payment in flight is inside local_balance: shown on its way, not spendable", () => {
    // Hub data, 7 Dec: local + remote stays 800 CKB on every channel while TLCs are pending.
    const v = ch({ local_balance: "0x8", offered_tlc_balance: "0x3", pending_tlcs: [{ amount: "0x3", payment_hash: "0xbb", status: { Outbound: "Committed" } }] });
    expect(displayedBalance(v)).toEqual({ spendable: 5n, onTheWay: 3n, held: 0n });
  });
  test("a held payment (a group order or a question) is not spendable until it is refunded", () => {
    const held = ch({ local_balance: "0x184", offered_tlc_balance: "0x2", pending_tlcs: [{ amount: "0x2", payment_hash: "0xdd", status: { Outbound: "Committed" } }] });
    expect(displayedBalance(held).spendable).toBe(0x182n);
  });
  test("a confirmed refund counts once: it never left local_balance and is no longer offered", () => {
    // The order closed early: 382 on the hub, and the pocket showed 384 by adding the refund again.
    const v = ch({ local_balance: "0x17e", offered_tlc_balance: "0x0", pending_tlcs: [{ amount: "0x2", payment_hash: "0xaa", status: { Outbound: "RemoveAckConfirmed" } }] });
    expect(displayedBalance(v).spendable).toBe(0x17en);
  });
  test("incoming holds are shown as held, not spendable", () => {
    const v = ch({ local_balance: "0x5", received_tlc_balance: "0x4", pending_tlcs: [{ amount: "0x4", payment_hash: "0xcc", status: { Inbound: "Committed" } }] });
    expect(displayedBalance(v)).toEqual({ spendable: 5n, onTheWay: 0n, held: 4n });
  });
});

describe("which payments still move (blocks take out and add money; QA area A finding 1)", () => {
  const tlc = (status: { Outbound?: string; Inbound?: string }) => ({ amount: "0x7", payment_hash: "0xee", status });
  test("offered or received and not removed: moving", () => {
    for (const s of ["LocalAnnounced", "Committed"]) expect(isMoving(tlc({ Outbound: s }))).toBe(true);
    for (const s of ["RemoteAnnounced", "AnnounceWaitPrevAck", "AnnounceWaitAck", "Committed"]) expect(isMoving(tlc({ Inbound: s }))).toBe(true);
  });
  test("removed, with or without the last acknowledgement: decided, not moving", () => {
    // Hub data, 8 Dec: a refunded hold listed as {"Inbound":"LocalRemoved"} for 7+ minutes, and
    // {"Outbound":"RemoveAckConfirmed"} entries kept from earlier runs, all with the balance whole.
    for (const s of ["RemoteRemoved", "RemoveWaitPrevAck", "RemoveWaitAck", "RemoveAckConfirmed"]) expect(isMoving(tlc({ Outbound: s }))).toBe(false);
    for (const s of ["LocalRemoved", "RemoveAckConfirmed"]) expect(isMoving(tlc({ Inbound: s }))).toBe(false);
  });
  test("a state this release does not name counts as moving (never let money out on a guess)", () => {
    expect(isMoving(tlc({ Outbound: "SomethingNew" }))).toBe(true);
    expect(isMoving(tlc({}))).toBe(true);
  });
  test("a channel with only a refunded hold left has nothing moving; with a live one it has", () => {
    expect(movingPayments(ch({ pending_tlcs: [tlc({ Inbound: "LocalRemoved" }), tlc({ Outbound: "RemoveAckConfirmed" })] }))).toEqual([]);
    expect(movingPayments(ch({ pending_tlcs: [tlc({ Outbound: "RemoveAckConfirmed" }), tlc({ Outbound: "Committed" })] }))).toHaveLength(1);
    expect(movingPayments(null)).toEqual([]);
  });
});

describe("what to do when the signer refuses a request (T-1, T-12, T-16)", () => {
  const h1 = `0x${"11".repeat(32)}`;
  const h2 = `0x${"22".repeat(32)}`;
  test("only the TLCs the commitment removes are decided, each with its implied outcome", () => {
    const msg = `commitment validation: TLC removed without a locally authorized resolution: ${h2} fulfilled`;
    expect(onSignerRefusal(msg)).toEqual({ kind: "resolve_removals", removals: [{ paymentHash: h2, outcome: "fulfilled" }] });
    expect(onSignerRefusal(`TLC removed without a locally authorized resolution: ${h1} refunded, ${h2} unknown`)).toEqual({
      kind: "resolve_removals", removals: [{ paymentHash: h1, outcome: "refunded" }, { paymentHash: h2, outcome: "unknown" }],
    });
  });
  test("a payout is approved only with the preimage; without it the pocket waits, never refunds", () => {
    expect(decideRemoval({ paymentHash: h1, outcome: "fulfilled" }, "0x33")).toBe("approve_fulfillment");
    expect(decideRemoval({ paymentHash: h1, outcome: "fulfilled" }, null)).toBe("wait");
    expect(decideRemoval({ paymentHash: h1, outcome: "unknown" }, null)).toBe("wait");
    expect(decideRemoval({ paymentHash: h1, outcome: "refunded" }, null)).toBe("approve_refund");
  });
  test("a pocket stuck on a wrongly approved refund records the payouts the hub proves", () => {
    expect(onSignerRefusal("commitment validation: balances do not match authorized TLC transitions")).toEqual({ kind: "record_proven_payouts" });
  });
  test("an incoming payment we never authorized: accept by hash, then refund (LLD §6.3a)", () => {
    expect(onSignerRefusal("commitment validation: TLC has no local payment authorization")).toEqual({ kind: "refuse_unauthorized_incoming" });
  });
  test("anything else is not handled automatically", () => {
    expect(onSignerRefusal("new TLC is resolved, expired or outside authorized expiry bounds")).toEqual({ kind: "stop", reason: "new TLC is resolved, expired or outside authorized expiry bounds" });
  });
});

describe("channel reserve", () => {
  const ch = (local: string, remote = "0", offered = "0", received = "0") => ({ local_balance: local, remote_balance: remote, offered_tlc_balance: offered, received_tlc_balance: received });
  test("is funding minus both balances; payments in flight are inside them already", () => {
    // Observed on the dev chain: a 500 CKB funding showed 400 CKB to spend.
    expect(channelReserve(50_000_000_000n, ch("40000000000"))).toBe(10_000_000_000n);
    expect(channelReserve(50_000_000_000n, ch("39500000000", "500000000", "500000000"))).toBe(10_000_000_000n);
  });
  test("is unknown without the funding amount, and never negative", () => {
    expect(channelReserve(null, ch("100"))).toBeNull();
    expect(channelReserve(50n, ch("100"))).toBeNull();
  });
});
