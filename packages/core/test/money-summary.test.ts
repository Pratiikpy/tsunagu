import { describe, expect, test } from "vitest";
import { asEarnings, EARNING_KINDS, earnedFrom, earningKind, earningsByMonth, lastMonths, monthKey, monthRange, returnedAmount, shareOf, splitByKind } from "../src/money-summary.js";

const units = (n: number) => BigInt(Math.round(n * 1e8));

describe("what kind of earning a payment is", () => {
  test("each block's payments land in the kind a creator thinks of", () => {
    expect(earningKind("group_order")).toBe("orders");
    expect(earningKind("goal")).toBe("orders");
    expect(earningKind("tip")).toBe("treats");
    expect(earningKind("unlock")).toBe("unlocks");
    expect(earningKind("metered")).toBe("unlocks");
    expect(earningKind("shop_item")).toBe("shop");
    expect(earningKind("invoice")).toBe("shop");
    expect(earningKind("membership")).toBe("clubs");
    expect(earningKind("ask")).toBe("questions");
  });
  test("anything else (apps, split shares, settle-up, unknown) is other", () => {
    for (const p of ["api_call", "split_payout", "settle_up", "something_new"]) expect(earningKind(p)).toBe("other");
  });
  test("the kinds have one fixed order, other last", () => {
    expect(EARNING_KINDS.at(-1)).toBe("other");
    expect(new Set(EARNING_KINDS).size).toBe(EARNING_KINDS.length);
  });
});

describe("earnings split by kind, per asset", () => {
  test("never adds RUSD to CKB: one split per asset, CKB first", () => {
    const splits = splitByKind([
      { purpose: "tip", assetId: "rusd", amount: units(2) },
      { purpose: "tip", assetId: "ckb", amount: units(5) },
      { purpose: "group_order", assetId: "ckb", amount: units(35) },
      { purpose: "unlock", assetId: "rusd", amount: units(1.5) },
    ]);
    expect(splits.map((s) => s.asset)).toEqual(["ckb", "rusd"]);
    expect(splits[0]).toEqual({ asset: "ckb", total: units(40), parts: [{ kind: "orders", amount: units(35) }, { kind: "treats", amount: units(5) }] });
    expect(splits[1]).toEqual({ asset: "rusd", total: units(3.5), parts: [{ kind: "treats", amount: units(2) }, { kind: "unlocks", amount: units(1.5) }] });
  });
  test("parts follow the fixed kind order and leave out kinds with nothing", () => {
    const [ckb] = splitByKind([
      { purpose: "api_call", assetId: "ckb", amount: 3n },
      { purpose: "membership", assetId: "ckb", amount: 2n },
      { purpose: "tip", assetId: "ckb", amount: 1n },
      { purpose: "shop_item", assetId: "ckb", amount: 0n },
    ]);
    expect(ckb?.parts.map((p) => p.kind)).toEqual(["treats", "clubs", "other"]);
    expect(ckb?.total).toBe(6n);
  });
  test("a missing or unknown asset is CKB, like every record before RUSD", () => {
    expect(splitByKind([{ purpose: "tip", assetId: null, amount: 4n }, { purpose: "tip", assetId: "usdt", amount: 1n }])).toEqual([
      { asset: "ckb", total: 5n, parts: [{ kind: "treats", amount: 5n }] },
    ]);
  });
  test("nothing earned is an empty list, not a zero row", () => {
    expect(splitByKind([])).toEqual([]);
    expect(splitByKind([{ purpose: "tip", assetId: "ckb", amount: 0n }])).toEqual([]);
  });
});

describe("what a creator earned (one definition for Home, Money and Stats)", () => {
  test("a split share is the collaborator's, not hers: earned is what reached her less the shares", () => {
    expect(earnedFrom({ purpose: "unlock", assetId: "ckb", amount: units(4.95), sharedOut: units(2.97) })).toBe(units(1.98));
    expect(earnedFrom({ purpose: "tip", assetId: "ckb", amount: units(9.9), sharedOut: 0n })).toBe(units(9.9));
  });
  test("never below zero, whatever the records say", () => {
    expect(earnedFrom({ purpose: "tip", assetId: "ckb", amount: 5n, sharedOut: 9n })).toBe(0n);
  });
  test("the audit's figures: 73.35 CKB reached her, 2.97 went to a collaborator, so she earned 70.38, as the hub showed", () => {
    const rows = asEarnings([
      { purpose: "tip", assetId: "ckb", amount: units(60), sharedOut: 0n },
      { purpose: "unlock", assetId: "ckb", amount: units(4.95), sharedOut: units(2.97) },
      { purpose: "metered", assetId: "ckb", amount: units(1.98), sharedOut: 0n },
      { purpose: "group_order", assetId: "ckb", amount: units(6.42), sharedOut: 0n },
    ]);
    expect(rows.reduce((s, r) => s + r.amount, 0n)).toBe(units(70.38));
    // Unlocks and chapters are one kind everywhere: 1.98 + 1.98.
    expect(splitByKind(rows)[0]?.parts.find((p) => p.kind === "unlocks")?.amount).toBe(units(3.96));
  });
  test("other fields travel unchanged, so the result feeds the month chart", () => {
    const at = new Date("2026-12-07T10:00:00Z");
    const [row] = asEarnings([{ purpose: "tip", assetId: "rusd", amount: 10n, sharedOut: 4n, at }]);
    expect(row).toMatchObject({ purpose: "tip", assetId: "rusd", amount: 6n, at });
    expect(earningsByMonth(asEarnings([{ purpose: "tip", assetId: "ckb", amount: 10n, sharedOut: 4n, at }]), ["2026-12"])[0]?.peak).toBe(6n);
  });
  test("money that went back is everything the payer put in, the fee included", () => {
    expect(returnedAmount({ amount: units(1.98), fee: units(0.02) })).toBe(units(2));
  });
});

describe("months", () => {
  test("a month is its UTC year and month", () => {
    expect(monthKey(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
    expect(monthKey(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
  });
  test("the last months run oldest first and cross the year", () => {
    expect(lastMonths(new Date("2027-02-10T00:00:00Z"), 4)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
  test("a month's range is its first instant to the next month's, in UTC", () => {
    expect(monthRange("2026-12")).toEqual({ start: new Date("2026-12-01T00:00:00Z"), end: new Date("2027-01-01T00:00:00Z") });
    expect(monthRange("2026-13")).toBeNull();
    expect(monthRange("26-1")).toBeNull();
    expect(monthRange("2026-00")).toBeNull();
  });
});

describe("earnings by month", () => {
  const months = ["2026-10", "2026-11", "2026-12"];
  test("each asset gets its own months, stacked by kind, with its peak", () => {
    const charts = earningsByMonth([
      { purpose: "tip", assetId: "ckb", amount: units(5), at: new Date("2026-11-03T10:00:00Z") },
      { purpose: "group_order", assetId: "ckb", amount: units(30), at: new Date("2026-12-01T00:00:00Z") },
      { purpose: "tip", assetId: "ckb", amount: units(2), at: new Date("2026-12-30T00:00:00Z") },
      { purpose: "unlock", assetId: "rusd", amount: units(1), at: new Date("2026-12-02T00:00:00Z") },
    ], months);
    expect(charts.map((c) => c.asset)).toEqual(["ckb", "rusd"]);
    const ckb = charts[0]!;
    expect(ckb.months.map((m) => m.month)).toEqual(months);
    expect(ckb.months.map((m) => m.total)).toEqual([0n, units(5), units(32)]);
    expect(ckb.months[2]!.parts).toEqual([{ kind: "orders", amount: units(30) }, { kind: "treats", amount: units(2) }]);
    expect(ckb.peak).toBe(units(32));
    expect(charts[1]!.months.map((m) => m.total)).toEqual([0n, 0n, units(1)]);
  });
  test("rows outside the months asked for are left out", () => {
    const charts = earningsByMonth([{ purpose: "tip", assetId: "ckb", amount: 9n, at: new Date("2026-09-30T23:59:59Z") }], months);
    expect(charts).toEqual([]);
  });
});

describe("a part's share of a whole", () => {
  test("is a percentage with two decimals, exact for big amounts", () => {
    expect(shareOf(units(1), units(3))).toBe(33.33);
    expect(shareOf(10n ** 25n, 4n * 10n ** 25n)).toBe(25);
  });
  test("of nothing is zero", () => {
    expect(shareOf(5n, 0n)).toBe(0);
  });
});
