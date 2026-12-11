import { describe, expect, test } from "vitest";
import { platformFee } from "../src/money.js";
import { isRefundablePurpose, refundQuote, refundReason, refundRefusal, REFUND_REASON_MAX } from "../src/refunds.js";

const base = { purpose: "shop_item", status: "paid", payerUserId: "u1", payerHasPocket: true, paidAt: new Date("2026-12-01T00:00:00Z"), alreadyRefunding: false, lightning: false };
const now = new Date("2026-12-10T00:00:00Z");

describe("refundQuote", () => {
  test("the payer gets back every shannon they paid, and the return hop's fee is on the creator", () => {
    const price = 1_000_000_000n; // the fan paid 10 CKB
    const { fee, payeeAmount } = platformFee(price, 100);
    const q = refundQuote(payeeAmount, fee, 100);
    expect(q.toPayer).toBe(price);
    // What arrives after the 1% hop is at least what they paid, never less.
    expect(platformFee(q.fromCreator, 100).payeeAmount).toBeGreaterThanOrEqual(price);
    expect(q.returnFee).toBe(q.fromCreator - price);
    expect(q.creatorCost).toBe(q.fromCreator - payeeAmount);
    // About 2% of the sale: the 1% kept on the way in and the 1% on the way back.
    expect(q.creatorCost * 1000n / price).toBeGreaterThanOrEqual(19n);
    expect(q.creatorCost * 1000n / price).toBeLessThanOrEqual(21n);
  });

  test("works for the smallest amounts and refuses nothing received", () => {
    expect(refundQuote(1n, 0n, 100).toPayer).toBe(1n);
    expect(() => refundQuote(0n, 0n, 100)).toThrow();
    expect(() => refundQuote(5n, -1n, 100)).toThrow();
  });
});

describe("refundRefusal", () => {
  test("a landed sale with a pocket behind it can be refunded", () => {
    expect(refundRefusal(base, now)).toBeNull();
    for (const p of ["tip", "unlock", "metered", "membership", "invoice", "ask"]) expect(refundRefusal({ ...base, purpose: p }, now)).toBeNull();
  });

  test("holds, settle-ups, split shares and refunds themselves are not refundable", () => {
    for (const p of ["group_order", "goal", "settle_up", "split_payout", "refund", "api_call"]) {
      expect(isRefundablePurpose(p)).toBe(false);
      expect(refundRefusal({ ...base, purpose: p }, now)).toMatch(/Only sales/);
    }
  });

  test("states the honest reason for each refusal", () => {
    expect(refundRefusal({ ...base, status: "waiting" }, now)).toMatch(/landed/);
    expect(refundRefusal({ ...base, alreadyRefunding: true }, now)).toMatch(/already/);
    expect(refundRefusal({ ...base, lightning: true }, now)).toMatch(/outside Tsunagu/);
    expect(refundRefusal({ ...base, payerUserId: null }, now)).toMatch(/outside Tsunagu/);
    expect(refundRefusal({ ...base, payerHasPocket: false }, now)).toMatch(/no pocket/);
    expect(refundRefusal({ ...base, paidAt: new Date("2026-01-01T00:00:00Z") }, now)).toMatch(/180 days/);
  });
});

describe("refundReason", () => {
  test("trims and folds spaces; empty is no note", () => {
    expect(refundReason("  out of   stock ")).toEqual({ reason: "out of stock" });
    expect(refundReason("   ")).toEqual({ reason: null });
    expect(refundReason(undefined)).toEqual({ reason: null });
  });
  test("refuses non-text and long notes", () => {
    expect(refundReason(42)).toHaveProperty("error");
    expect(refundReason("x".repeat(REFUND_REASON_MAX + 1))).toHaveProperty("error");
  });
});
