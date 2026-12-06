import { describe, expect, test } from "vitest";
import { SHANNONS_PER_CKB } from "../src/money.js";
import { ckbEquivalent, supporterLevel, supporterTotal, toNextLevel, usdPerCkbOf } from "../src/supporters.js";

const ckb = (n: number) => BigInt(n) * SHANNONS_PER_CKB;

describe("supporter levels", () => {
  test("levels start at the exact thresholds", () => {
    expect(supporterLevel(0n).key).toBe("friend");
    expect(supporterLevel(ckb(50) - 1n).key).toBe("friend");
    expect(supporterLevel(ckb(50)).key).toBe("regular");
    expect(supporterLevel(ckb(200)).key).toBe("champion");
    expect(supporterLevel(ckb(999)).key).toBe("champion");
    expect(supporterLevel(ckb(1000)).key).toBe("patron");
    expect(supporterLevel(ckb(1_000_000)).key).toBe("patron");
  });
  test("a negative total counts as zero", () => {
    expect(supporterLevel(-5n).key).toBe("friend");
  });
  test("the distance to the next level is exact, and there is none at the top", () => {
    expect(toNextLevel(ckb(30))).toEqual({ next: expect.objectContaining({ key: "regular" }), remaining: ckb(20) });
    expect(toNextLevel(ckb(1000))).toBeNull();
  });
});

describe("supporter levels with RUSD", () => {
  const rusd = (n: number) => BigInt(Math.round(n * 1e8));
  test("CKB counts as itself whatever rate is given", () => {
    expect(ckbEquivalent(ckb(7), "ckb", null)).toBe(ckb(7));
    expect(ckbEquivalent(ckb(7), "ckb", 0.5)).toBe(ckb(7));
  });
  test("RUSD counts as dollars divided by the dollar price of a CKB", () => {
    // 1 CKB = $0.005, so $5 RUSD is 1000 CKB: enough for a patron.
    expect(ckbEquivalent(rusd(5), "rusd", 0.005)).toBe(ckb(1000));
    expect(supporterLevel(ckbEquivalent(rusd(5), "rusd", 0.005) as bigint).key).toBe("patron");
    expect(ckbEquivalent(rusd(0.25), "rusd", 0.005)).toBe(ckb(50));
  });
  test("rounds down and stays exact for large amounts", () => {
    expect(ckbEquivalent(1n, "rusd", 0.5)).toBe(2n);
    expect(ckbEquivalent(rusd(1_000_000_000), "rusd", 0.004)).toBe(ckb(250_000_000_000));
  });
  test("no usable rate means no equivalent, never a guess", () => {
    for (const bad of [null, undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(ckbEquivalent(rusd(5), "rusd", bad)).toBeNull();
    expect(ckbEquivalent(rusd(5), "rusd", 1e-15)).toBeNull();
  });
  test("reads the dollar rate out of a stored quote", () => {
    expect(usdPerCkbOf({ source: "CoinGecko", at: "x", perCkb: { usd: 0.0042, php: 0.2 } })).toBe(0.0042);
    for (const bad of [null, undefined, {}, { perCkb: {} }, { perCkb: { usd: "0.1" } }, { perCkb: { usd: 0 } }, "x"]) expect(usdPerCkbOf(bad)).toBeNull();
  });
  test("a supporter's total mixes assets only through each payment's own rate", () => {
    const { total, uncounted } = supporterTotal([
      { asset: "ckb", amount: ckb(30), usdPerCkb: null },
      { asset: "rusd", amount: rusd(0.1), usdPerCkb: 0.005 }, // 20 CKB then
      { asset: "rusd", amount: rusd(0.1), usdPerCkb: 0.01 }, // 10 CKB then
    ]);
    expect(total).toBe(ckb(60));
    expect(uncounted).toBe(0);
  });
  test("RUSD without a stored quote counts at the fallback rate, and is left out with none", () => {
    const payments = [{ asset: "rusd" as const, amount: rusd(0.1), usdPerCkb: null }, { asset: "ckb" as const, amount: ckb(1), usdPerCkb: null }];
    expect(supporterTotal(payments, 0.005)).toEqual({ total: ckb(21), uncounted: 0 });
    expect(supporterTotal(payments, null)).toEqual({ total: ckb(1), uncounted: 1 });
    expect(supporterTotal(payments)).toEqual({ total: ckb(1), uncounted: 1 });
  });
});
