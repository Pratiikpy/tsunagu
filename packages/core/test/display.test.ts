import { describe, expect, it, test } from "vitest";
import { formatBalance, formatBalanceUnits, formatLocalMoney, formatPrice, formatPriceUnits, roundUpToCent } from "../src/display.js";

const units = (n: number) => BigInt(Math.round(n * 1e8));

describe("amounts in the viewer's own money", () => {
  test("two decimals, never four (the audit's ≈ $0.7128 and Worth $0.0088)", () => {
    expect(formatLocalMoney(0.7128, "usd", "en-US")).toBe("$0.71");
    expect(formatLocalMoney(4.95, "usd", "en-US")).toBe("$4.95");
    expect(formatLocalMoney(12, "eur", "en-US")).toBe("€12.00");
  });
  test("less than a cent says so instead of showing fractions of a cent", () => {
    expect(formatLocalMoney(0.0088, "usd", "en-US")).toBe("< $0.01");
    expect(formatLocalMoney(0.0053, "usd", "en-US")).toBe("< $0.01");
  });
  test("yen, won, rupiah and dong have no decimals", () => {
    expect(formatLocalMoney(731.4, "jpy", "en-US")).toBe("¥731");
    expect(formatLocalMoney(0.4, "jpy", "en-US")).toBe("< ¥1");
  });
  test("zero is zero", () => {
    expect(formatLocalMoney(0, "usd", "en-US")).toBe("$0.00");
  });
});

describe("balances in CKB and RUSD", () => {
  test("two decimals from 1 up, rounded down (the audit's 383.84939091 CKB)", () => {
    expect(formatBalance(units(383.84939091), "ckb")).toBe("383.84 CKB");
    expect(formatBalance(units(1234.999), "rusd")).toBe("1,234.99 RUSD");
    expect(formatBalanceUnits(units(400))).toBe("400");
    expect(formatBalanceUnits(units(4.5))).toBe("4.5");
  });
  test("four decimals below 1, so a small balance isn't shown as nothing", () => {
    expect(formatBalanceUnits(units(0.04951234))).toBe("0.0495");
    expect(formatBalanceUnits(units(0.00001))).toBe("0");
    expect(formatBalanceUnits(0n)).toBe("0");
  });
  test("never more than is there", () => {
    expect(formatBalanceUnits(units(9.999))).toBe("9.99");
  });
});

describe("a price before paying (QA area C: local prices reached fans with eight decimals)", () => {
  test("whole and two-decimal prices are shown exactly; anything finer is rounded and marked", () => {
    expect(formatPrice(5n * 100_000_000n, "ckb")).toBe("5 CKB");
    expect(formatPrice(100_000n * 100_000_000n, "ckb")).toBe("100,000 CKB");
    expect(formatPrice(2_475_000_000n, "rusd")).toBe("24.75 RUSD");
    expect(formatPriceUnits(4_902_297_217n)).toEqual({ text: "≈ 49.02", exact: false });
    expect(formatPriceUnits(4_902_500_000n)).toEqual({ text: "≈ 49.03", exact: false });
    expect(formatPriceUnits(1n)).toEqual({ text: "≈ 0.01", exact: false });
  });
});

describe("roundUpToCent (fan audit F-12)", () => {
  it("rounds a shortfall up to the next hundredth", () => {
    expect(roundUpToCent(66_906_060_606n)).toBe(66_907_000_000n);
  });
  it("keeps an exact hundredth and zero", () => {
    expect(roundUpToCent(100_000_000n)).toBe(100_000_000n);
    expect(roundUpToCent(0n)).toBe(0n);
    expect(roundUpToCent(-5n)).toBe(0n);
  });
  it("never shows a positive shortfall as nothing", () => {
    expect(roundUpToCent(1n)).toBe(1_000_000n);
  });
});
