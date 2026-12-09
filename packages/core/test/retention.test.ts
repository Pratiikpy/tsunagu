import { describe, expect, test } from "vitest";
import { countsAsSupport, isSuiteHandle, percent, supporterRetention, weeklyRetention, type PaymentFact } from "../src/retention.js";

const HER = "creator";
const pay = (payerId: string | null, at: string, extra: Partial<PaymentFact> = {}): PaymentFact =>
  ({ payerId, payeeId: HER, purpose: "tip", status: "paid", at: new Date(at), ...extra });

describe("which payments count as a supporter paying", () => {
  test("paid support from someone else counts", () => {
    expect(countsAsSupport(pay("aiko", "2026-12-01T10:00:00Z"))).toBe(true);
    for (const purpose of ["group_order", "goal", "shop_item", "unlock", "metered", "membership", "ask", "invoice"]) {
      expect(countsAsSupport(pay("aiko", "2026-12-01T10:00:00Z", { purpose }))).toBe(true);
    }
  });
  test("refunded, failed, held, waiting, open and expired money never counts", () => {
    for (const status of ["refunded", "failed", "held", "waiting", "open", "expired"]) {
      expect(countsAsSupport(pay("aiko", "2026-12-01T10:00:00Z", { status }))).toBe(false);
    }
  });
  test("a split share, a settle-up and an app's call are not supporters; nor is the creator paying herself", () => {
    for (const purpose of ["split_payout", "settle_up", "api_call"]) expect(countsAsSupport(pay("aiko", "2026-12-01T10:00:00Z", { purpose }))).toBe(false);
    expect(countsAsSupport(pay(HER, "2026-12-01T10:00:00Z"))).toBe(false);
    expect(countsAsSupport(pay(null, "2026-12-01T10:00:00Z"))).toBe(false);
  });
});

describe("returning supporters and repeat rate", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  test("nobody yet: no rate, empty cohorts", () => {
    const r = supporterRetention([], { zone: "UTC", now });
    expect(r).toMatchObject({ people: 0, returning: 0, repeatRate: null, columns: 5 });
    expect(r.cohorts.map((c) => c.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(r.cohorts.every((c) => c.people === 0)).toBe(true);
    expect(percent(r.repeatRate)).toBe("–");
  });
  test("one person paying many times in one day is one person, not returning", () => {
    const r = supporterRetention([pay("aiko", "2026-12-01T09:00:00Z"), pay("aiko", "2026-12-01T12:00:00Z"), pay("aiko", "2026-12-01T23:59:00Z")], { zone: "UTC", now });
    expect(r).toMatchObject({ people: 1, returning: 0, repeatRate: 0 });
  });
  test("two days in her zone, even when UTC calls them one day", () => {
    // 14:30 and 15:30 UTC on 1 Dec are 23:30 on 1 Dec and 00:30 on 2 Dec in Tokyo.
    const rows = [pay("aiko", "2026-12-01T14:30:00Z"), pay("aiko", "2026-12-01T15:30:00Z")];
    expect(supporterRetention(rows, { zone: "UTC", now }).returning).toBe(0);
    expect(supporterRetention(rows, { zone: "Asia/Tokyo", now }).returning).toBe(1);
  });
  test("CKB one day and RUSD the next is one returning person", () => {
    const r = supporterRetention([pay("aiko", "2026-12-01T10:00:00Z"), pay("aiko", "2026-12-02T10:00:00Z", { purpose: "shop_item" })], { zone: "UTC", now });
    expect(r).toMatchObject({ people: 1, returning: 1, repeatRate: 1 });
  });
  test("a refund on the second day does not make anyone returning", () => {
    const r = supporterRetention([pay("aiko", "2026-12-01T10:00:00Z"), pay("aiko", "2026-12-03T10:00:00Z", { status: "refunded" }), pay("ben", "2026-12-03T10:00:00Z")], { zone: "UTC", now });
    expect(r).toMatchObject({ people: 2, returning: 0, repeatRate: 0 });
    expect(percent(0.4)).toBe("40%");
  });
  test("her own test payments do not count her as a supporter", () => {
    const r = supporterRetention([pay(HER, "2026-12-01T10:00:00Z"), pay(HER, "2026-12-05T10:00:00Z")], { zone: "UTC", now });
    expect(r.people).toBe(0);
  });
});

describe("monthly cohorts", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  test("people sit in the month they first paid; later months count who paid again", () => {
    const rows = [
      // Aiko: first in October, again in November and December.
      pay("aiko", "2026-10-03T10:00:00Z"), pay("aiko", "2026-11-04T10:00:00Z"), pay("aiko", "2026-12-01T10:00:00Z"),
      // Ben: first in October, again only in December.
      pay("ben", "2026-10-20T10:00:00Z"), pay("ben", "2026-12-02T10:00:00Z"),
      // Chi: October only, twice (returning, but never in a later month).
      pay("chi", "2026-10-05T10:00:00Z"), pay("chi", "2026-10-25T10:00:00Z"),
      // Dee: first in November.
      pay("dee", "2026-11-10T10:00:00Z"),
    ];
    const r = supporterRetention(rows, { zone: "UTC", now, months: 3 });
    expect(r.columns).toBe(2);
    expect(r.people).toBe(4);
    expect(r.returning).toBe(3);
    expect(r.cohorts).toEqual([
      { month: "2026-10", people: 3, again: [1, 2], anyLater: 2 },
      { month: "2026-11", people: 1, again: [0, null], anyLater: 0 },
      { month: "2026-12", people: 0, again: [null, null], anyLater: 0 },
    ]);
  });
  test("a cohort is cut at the month boundary in her zone, not in UTC", () => {
    // 20:00 UTC on 30 Nov is already 1 December in Tokyo.
    const rows = [pay("aiko", "2026-11-30T20:00:00Z")];
    expect(supporterRetention(rows, { zone: "UTC", now }).cohorts.find((c) => c.people)?.month).toBe("2026-11");
    expect(supporterRetention(rows, { zone: "Asia/Tokyo", now }).cohorts.find((c) => c.people)?.month).toBe("2026-12");
  });
  test("people who first paid before the table's months still count as people and returning", () => {
    const r = supporterRetention([pay("old", "2025-01-01T10:00:00Z"), pay("old", "2026-12-01T10:00:00Z")], { zone: "UTC", now, months: 3 });
    expect(r).toMatchObject({ people: 1, returning: 1 });
    expect(r.cohorts.every((c) => c.people === 0)).toBe(true);
  });
  test("the table wraps over a new year", () => {
    const r = supporterRetention([pay("aiko", "2026-12-20T10:00:00Z"), pay("aiko", "2027-01-02T10:00:00Z")], { zone: "UTC", now: new Date("2027-01-05T00:00:00Z"), months: 2 });
    expect(r.cohorts).toEqual([
      { month: "2026-12", people: 1, again: [1], anyLater: 1 },
      { month: "2027-01", people: 0, again: [null], anyLater: 0 },
    ]);
  });
});

describe("week-on-week retention", () => {
  // Wednesday 9 December 2026; its week starts Monday 7 December.
  const now = new Date("2026-12-09T12:00:00Z");
  test("each week counts who was active and how many of last week's people came back", () => {
    const e = (personId: string, at: string) => ({ personId, at: new Date(at) });
    const weeks = weeklyRetention([
      e("a", "2026-11-23T10:00:00Z"), e("b", "2026-11-24T10:00:00Z"), e("c", "2026-11-25T10:00:00Z"), // week of 23 Nov
      e("a", "2026-11-30T10:00:00Z"), e("a", "2026-12-01T10:00:00Z"), e("d", "2026-12-06T23:00:00Z"), // week of 30 Nov
      e("a", "2026-12-07T00:00:00Z"), e("d", "2026-12-08T10:00:00Z"), e("e", "2026-12-08T10:00:00Z"), // this week
    ], { zone: "UTC", now, weeks: 2 });
    expect(weeks).toEqual([
      { week: "2026-11-30", active: 2, kept: 1, before: 3, rate: 1 / 3 },
      { week: "2026-12-07", active: 3, kept: 2, before: 2, rate: 1 },
    ]);
  });
  test("no one the week before gives no rate", () => {
    expect(weeklyRetention([], { zone: "UTC", now, weeks: 1 })).toEqual([{ week: "2026-12-07", active: 0, kept: 0, before: 0, rate: null }]);
  });
});

describe("recognising the suites' accounts by handle", () => {
  test("label + Date.now() in base 36, made seconds later", () => {
    const at = new Date("2026-12-07T13:36:05.237Z");
    const stamp = (at.getTime() - 3000).toString(36);
    expect(isSuiteHandle(`ne${stamp}`, at)).toBe(true);
    expect(isSuiteHandle(`t${stamp}123`, at)).toBe(true); // auth.spec adds a random number
    expect(isSuiteHandle(`mika${stamp}`, at)).toBe(true);
  });
  test("the QA scripts' qa handles: qa + a letter or two + the last six base-36 digits", () => {
    // Real rows from the dev database.
    expect(isSuiteHandle("qaadxwgx5", new Date("2026-12-08T00:07:12.153Z"))).toBe(true);
    expect(isSuiteHandle("qaadxyuu8", new Date("2026-12-08T00:09:03.476Z"))).toBe(true);
  });
  test("a stamp from another time, or a person's chosen name, is not a suite handle", () => {
    const at = new Date("2026-12-07T13:36:05.237Z");
    expect(isSuiteHandle(`ne${(at.getTime() - 3_600_000).toString(36)}`, at)).toBe(false);
    for (const name of ["hana_draws", "aikoillustrates", "qatarfan", "mochimochi", "kitty12345", "qa1234567", null, ""]) {
      expect(isSuiteHandle(name, at)).toBe(false);
    }
  });
});
