import { describe, expect, test } from "vitest";
import { formatCkb, parseCkb, platformFee, SHANNONS_PER_CKB } from "../src/money.js";

describe("parseCkb", () => {
  test("parses whole and fractional CKB exactly, with no floating point", () => {
    expect(parseCkb("1")).toBe(SHANNONS_PER_CKB);
    expect(parseCkb("0.00000001")).toBe(1n);
    expect(parseCkb("1234.5")).toBe(123_450_000_000n);
    expect(parseCkb("0.1")).toBe(10_000_000n);
  });

  test("accepts surrounding whitespace and a leading zero-less fraction", () => {
    expect(parseCkb(" 2.5 ")).toBe(250_000_000n);
    expect(parseCkb(".5")).toBe(50_000_000n);
  });

  test("rejects more than 8 decimals, negatives, empty and junk input", () => {
    for (const bad of ["0.000000001", "-1", "", " ", "1e3", "abc", "1.2.3", "1,000", "NaN", "Infinity"]) {
      expect(() => parseCkb(bad), bad).toThrow();
    }
  });
});

describe("formatCkb", () => {
  test("prints the shortest exact decimal with grouping", () => {
    expect(formatCkb(123_450_000_000n)).toBe("1,234.5");
    expect(formatCkb(1n)).toBe("0.00000001");
    expect(formatCkb(0n)).toBe("0");
    expect(formatCkb(100_000_000_000_000n)).toBe("1,000,000");
  });

  test("round-trips with parseCkb", () => {
    for (const v of [0n, 1n, 99_999_999n, 100_000_000n, 123_456_789_012n]) {
      expect(parseCkb(formatCkb(v).replaceAll(",", ""))).toBe(v);
    }
  });

  test("refuses negative amounts", () => {
    expect(() => formatCkb(-1n)).toThrow();
  });
});

describe("platformFee", () => {
  test("matches the T-15 testnet result: 1% of 1,010,000 is 10,100 rounded down; payee gets the rest", () => {
    // In T-15 the payee's request was 1,000,000 and the fan offered 10,000. Here the listed
    // price is what the fan pays in total.
    const r = platformFee(1_010_000n, 100);
    expect(r.fee).toBe(10_100n);
    expect(r.payeeAmount).toBe(999_900n);
    expect(r.fee + r.payeeAmount).toBe(1_010_000n);
  });

  test("rounds the fee down and gives the remainder to the payee", () => {
    const r = platformFee(199n, 100); // 1.99 -> 1
    expect(r.fee).toBe(1n);
    expect(r.payeeAmount).toBe(198n);
  });

  test("max_fee_rate (per thousand) is the ceiling of fee*1000 / payee amount, so the fee is allowed", () => {
    const r = platformFee(1_010_000n, 100);
    // ceil(10_100 * 1000 / 999_900) = ceil(10.101...) = 11
    expect(r.maxFeeRatePerThousand).toBe(11n);
    expect(r.payeeAmount * r.maxFeeRatePerThousand >= r.fee * 1000n).toBe(true);
  });

  test("a zero rate means no fee and a zero cap", () => {
    const r = platformFee(500n, 0);
    expect(r).toEqual({ fee: 0n, payeeAmount: 500n, maxFeeRatePerThousand: 0n });
  });

  test("rejects non-positive prices and out-of-range rates", () => {
    expect(() => platformFee(0n, 100)).toThrow();
    expect(() => platformFee(-5n, 100)).toThrow();
    expect(() => platformFee(100n, -1)).toThrow();
    expect(() => platformFee(100n, 10_000)).toThrow(); // 100% leaves the payee nothing
    expect(() => platformFee(100n, 1.5)).toThrow();
  });
});
