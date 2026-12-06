import { describe, expect, test } from "vitest";
import { addToTotals, formatTotals, isZeroTotals, sumByAsset, totalIn, totalsEntries, totalsFromStrings, totalsToStrings, worthInCurrency } from "../src/asset-totals.js";

const units = (n: number) => BigInt(Math.round(n * 1e8));

describe("totals per asset", () => {
  test("sums by asset and never adds RUSD to CKB", () => {
    const totals = sumByAsset([
      { assetId: "ckb", amount: units(100) },
      { assetId: "rusd", amount: units(4) },
      { assetId: "ckb", amount: units(20) },
      { assetId: "rusd", amount: units(0.5) },
    ]);
    expect(totals).toEqual({ ckb: units(120), rusd: units(4.5) });
  });
  test("a row with a missing or unknown asset is CKB, like every record before RUSD", () => {
    expect(sumByAsset([{ assetId: null, amount: 5n }, { assetId: "usdt", amount: 6n }, { assetId: undefined, amount: 1n }])).toEqual({ ckb: 12n });
  });
  test("addToTotals leaves the totals it was given untouched", () => {
    const before = { ckb: 1n };
    const after = addToTotals(before, "rusd", 2n);
    expect(before).toEqual({ ckb: 1n });
    expect(after).toEqual({ ckb: 1n, rusd: 2n });
  });
  test("formats each non-zero asset, CKB first, and shows only those", () => {
    expect(formatTotals({ ckb: units(120), rusd: units(4.5) })).toBe("120 CKB · 4.5 RUSD");
    expect(formatTotals({ rusd: units(4.5), ckb: 0n })).toBe("4.5 RUSD");
    expect(formatTotals({ ckb: units(1234.5) })).toBe("1,234.5 CKB");
  });
  test("with nothing to show, keeps the zero wording it is given", () => {
    expect(formatTotals({})).toBe("0 CKB");
    expect(formatTotals({ ckb: 0n, rusd: 0n }, "Nothing yet")).toBe("Nothing yet");
    expect(isZeroTotals({ ckb: 0n })).toBe(true);
    expect(isZeroTotals({ rusd: 1n })).toBe(false);
  });
  test("entries come in a fixed order and totalIn reads one asset", () => {
    expect(totalsEntries({ rusd: 2n, ckb: 3n }).map(([a]) => a)).toEqual(["ckb", "rusd"]);
    expect(totalIn({ rusd: 2n }, "ckb")).toBe(0n);
  });
  test("round-trips through strings for a client component and drops junk", () => {
    const totals = { ckb: units(7), rusd: 1n };
    expect(totalsFromStrings(totalsToStrings(totals))).toEqual(totals);
    expect(totalsFromStrings({ ckb: "-5", rusd: "1.5", usdt: "3", foo: "x" })).toEqual({});
  });
});

describe("worth when paid", () => {
  const perCkb = { usd: 0.005, php: 0.3, jpy: 0.75 };
  test("CKB uses its rate in the currency", () => {
    expect(worthInCurrency(units(200), "ckb", perCkb, "usd")).toBeCloseTo(1);
    expect(worthInCurrency(units(10), "ckb", perCkb, "php")).toBeCloseTo(3);
  });
  test("RUSD is a dollar, and reaches other currencies through the dollar's CKB price", () => {
    expect(worthInCurrency(units(4.5), "rusd", perCkb, "usd")).toBeCloseTo(4.5);
    expect(worthInCurrency(units(4.5), "rusd", null, "usd")).toBeCloseTo(4.5);
    expect(worthInCurrency(units(1), "rusd", perCkb, "php")).toBeCloseTo(60);
  });
  test("no usable rate gives null", () => {
    expect(worthInCurrency(units(1), "ckb", { usd: 0 }, "usd")).toBeNull();
    expect(worthInCurrency(units(1), "ckb", undefined, "usd")).toBeNull();
    expect(worthInCurrency(units(1), "rusd", { php: 0.3 }, "php")).toBeNull();
    expect(worthInCurrency(units(1), "rusd", perCkb, "eur")).toBeNull();
  });
});
