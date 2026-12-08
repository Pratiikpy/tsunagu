import { describe, expect, test } from "vitest";
import { addWeeksIn, dayKeyIn, dayStartIn, monthKeyIn, weekStartIn, zonedInstant } from "../src/calendar.js";
import { earningsByMonth, lastMonths, monthKey, monthRange } from "../src/money-summary.js";
import { pendingMoney } from "../src/held-money.js";

// QA area F, finding 4: a Tokyo creator's treat paid at 05:00 on 1 Dec (20:00 UTC on 30 Nov).
const TOKYO_DEC_FIRST = new Date("2026-11-30T20:00:00Z");

describe("months, weeks and days in the creator's own time zone", () => {
  test("a treat paid early on 1 December in Tokyo is December's, though UTC still says November", () => {
    expect(monthKey(TOKYO_DEC_FIRST, "Asia/Tokyo")).toBe("2026-12");
    expect(monthKey(TOKYO_DEC_FIRST)).toBe("2026-11");
    const dec = monthRange("2026-12", "Asia/Tokyo")!;
    expect(dec.start.toISOString()).toBe("2026-11-30T15:00:00.000Z");
    expect(dec.end.toISOString()).toBe("2026-12-31T15:00:00.000Z");
    expect(TOKYO_DEC_FIRST >= dec.start && TOKYO_DEC_FIRST < dec.end).toBe(true);
    const charts = earningsByMonth([{ purpose: "tip", assetId: "ckb", amount: 99_000_000n, at: TOKYO_DEC_FIRST }], ["2026-11", "2026-12"], "Asia/Tokyo");
    expect(charts[0]!.months.map((m) => m.total)).toEqual([0n, 99_000_000n]);
  });
  test("zones behind UTC and clock changes: New York's March starts at 05:00 UTC, its April at 04:00", () => {
    const march = monthRange("2026-03", "America/New_York")!;
    expect(march.start.toISOString()).toBe("2026-03-01T05:00:00.000Z");
    expect(march.end.toISOString()).toBe("2026-04-01T04:00:00.000Z");
    expect(zonedInstant("America/New_York", 2026, 11, 1).toISOString()).toBe("2026-11-01T04:00:00.000Z");
  });
  test("the months picked from now follow the zone too", () => {
    expect(lastMonths(TOKYO_DEC_FIRST, 2, "Asia/Tokyo")).toEqual(["2026-11", "2026-12"]);
    expect(lastMonths(TOKYO_DEC_FIRST, 2)).toEqual(["2026-10", "2026-11"]);
    expect(lastMonths(new Date("2026-01-15T00:00:00Z"), 3, "UTC")).toEqual(["2025-11", "2025-12", "2026-01"]);
  });
  test("a week starts on Monday at midnight where she lives", () => {
    // Monday 7 Dec 2026, 02:00 in Tokyo, is still Sunday 6 Dec in UTC.
    const mondayTokyo = new Date("2026-12-06T17:00:00Z");
    expect(weekStartIn(mondayTokyo, "Asia/Tokyo").toISOString()).toBe("2026-12-06T15:00:00.000Z");
    expect(weekStartIn(mondayTokyo, "UTC").toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(addWeeksIn(new Date("2026-12-06T15:00:00Z"), -1, "Asia/Tokyo").toISOString()).toBe("2026-11-29T15:00:00.000Z");
    expect(dayKeyIn(mondayTokyo, "Asia/Tokyo")).toBe("2026-12-07");
    expect(dayStartIn(mondayTokyo, "Asia/Tokyo").toISOString()).toBe("2026-12-06T15:00:00.000Z");
    expect(monthKeyIn(mondayTokyo, "Pacific/Honolulu")).toBe("2026-12");
  });
});

describe("held and waiting money read the same on every screen", () => {
  test("what reaches her and what the fans put in, per asset, never added across assets", () => {
    // QA area F: two order places and two questions, 10 CKB put in, 9.9 CKB reaching her (the pocket's figure).
    const m = pendingMoney([
      { assetId: "ckb", amount: 297_000_000n, fee: 3_000_000n }, { assetId: "ckb", amount: 297_000_000n, fee: 3_000_000n },
      { assetId: "ckb", amount: 198_000_000n, fee: 2_000_000n }, { assetId: "ckb", amount: 198_000_000n, fee: 2_000_000n },
      { assetId: "rusd", amount: 297_000_000n, fee: 3_000_000n },
    ]);
    expect(m.reaches).toEqual({ ckb: 990_000_000n, rusd: 297_000_000n });
    expect(m.putIn).toEqual({ ckb: 1_000_000_000n, rusd: 300_000_000n });
  });
});
