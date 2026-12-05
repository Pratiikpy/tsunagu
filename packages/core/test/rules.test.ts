import { describe, expect, test } from "vitest";
import { holdFinalExpiryDelta, lockTimes, MAX_HOLD_DEADLINE_MS, MAX_TLC_EXPIRY_LIMIT_MS, TRAMPOLINE_MARGIN_MS, validateGroupOrder, validateHandle, validateMessage, MAX_OPEN_HOLDS_PER_CREATOR } from "../src/rules.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 1_800_000_000_000;

describe("handle", () => {
  test("3–30 characters of [a-z0-9_], not reserved", () => {
    expect(validateHandle("mika_draws")).toEqual({ ok: true });
    expect(validateHandle("ab").ok).toBe(false);
    expect(validateHandle("a".repeat(31)).ok).toBe(false);
    expect(validateHandle("Mika").ok).toBe(false);
    expect(validateHandle("mika-draws").ok).toBe(false);
    expect(validateHandle("admin").ok).toBe(false);
    expect(validateHandle("api").ok).toBe(false);
    for (const route of ["start", "signin", "home", "pocket", "r"]) expect(validateHandle(route).ok).toBe(false);
  });
});

describe("group order", () => {
  const base = { target: 30, deadlineMs: NOW + 3 * DAY, nowMs: NOW, unitPrice: 350n * 100_000_000n, dustLimit: 61n * 100_000_000n,
    freeReceivingRoom: 20_000n * 100_000_000n, openHolds: 0 };
  test("a reasonable order passes", () => {
    expect(validateGroupOrder(base)).toEqual({ ok: true });
  });
  test("target 2–500", () => {
    expect(validateGroupOrder({ ...base, target: 1 }).ok).toBe(false);
    expect(validateGroupOrder({ ...base, target: 501 }).ok).toBe(false);
  });
  test("deadline 1 hour to 12 days ahead", () => {
    expect(validateGroupOrder({ ...base, deadlineMs: NOW + HOUR - 1 }).ok).toBe(false);
    expect(validateGroupOrder({ ...base, deadlineMs: NOW + 12 * DAY + 1 }).ok).toBe(false);
    expect(validateGroupOrder({ ...base, deadlineMs: NOW + 12 * DAY }).ok).toBe(true);
  });
  test("unit price above the asset's dust limit", () => {
    expect(validateGroupOrder({ ...base, unitPrice: base.dustLimit }).ok).toBe(false);
  });
  test("target × price must fit the creator's free receiving room (T-13)", () => {
    const r = validateGroupOrder({ ...base, freeReceivingRoom: 30n * base.unitPrice - 1n });
    expect(r).toMatchObject({ ok: false, field: "target" });
  });
  test("open holds stay under the hub's per-creator limit with headroom (T-6)", () => {
    expect(MAX_OPEN_HOLDS_PER_CREATOR).toBe(60);
    expect(validateGroupOrder({ ...base, openHolds: 31 }).ok).toBe(false);
    expect(validateGroupOrder({ ...base, openHolds: 30 }).ok).toBe(true);
  });
});


describe("message", () => {
  test("at most 280 characters (code points, not UTF-16 units)", () => {
    expect(validateMessage("🌸".repeat(280)).ok).toBe(true);
    expect(validateMessage("🌸".repeat(281)).ok).toBe(false);
  });
});

describe("lock times (T-7)", () => {
  test("instant purchase: payer limit 3 days, payee accepts up to Fiber's maximum plus margin", () => {
    expect(lockTimes({ kind: "instant", nowMs: NOW })).toEqual({ payerTlcExpiryLimitMs: 3 * DAY, payeeMaxTlcExpiryMs: NOW + MAX_TLC_EXPIRY_LIMIT_MS + TRAMPOLINE_MARGIN_MS + DAY });
  });
  test("hold: the payer's limit is the invoice's final delta plus the trampoline margin", () => {
    const deadlineMs = NOW + 5 * DAY;
    const t = lockTimes({ kind: "hold", nowMs: NOW, deadlineMs });
    expect(t.payerTlcExpiryLimitMs).toBe(holdFinalExpiryDelta(deadlineMs, NOW) + TRAMPOLINE_MARGIN_MS);
    // Observed bug: the payer computed its limit 56 ms after the invoice and came out below the
    // invoice's final delta. With the invoice's exact delta that cannot happen.
    const invoiceDelta = holdFinalExpiryDelta(deadlineMs, NOW);
    const later = lockTimes({ kind: "hold", nowMs: NOW + 56, deadlineMs, finalExpiryDeltaMs: invoiceDelta });
    expect(later.payerTlcExpiryLimitMs).toBeGreaterThan(invoiceDelta);
  });
  test("the longest order fits under Fiber's 14-day cap, and the payee accepts what the payer sends", () => {
    for (const d of [HOUR, DAY, 12 * DAY]) {
      const t = lockTimes({ kind: "hold", nowMs: NOW, deadlineMs: NOW + d });
      expect(t.payerTlcExpiryLimitMs).toBeLessThanOrEqual(MAX_TLC_EXPIRY_LIMIT_MS);
      expect(t.payerTlcExpiryLimitMs).toBeGreaterThanOrEqual(holdFinalExpiryDelta(NOW + d, NOW) + TRAMPOLINE_MARGIN_MS);
      expect(NOW + t.payerTlcExpiryLimitMs).toBeLessThan(t.payeeMaxTlcExpiryMs);
    }
    const i = lockTimes({ kind: "instant", nowMs: NOW });
    expect(NOW + i.payerTlcExpiryLimitMs).toBeLessThan(i.payeeMaxTlcExpiryMs);
  });
});

describe("instant payments from payers outside Tsunagu", () => {
  test("a payee accepts an instant payment whose expiry is up to Fiber's maximum away", () => {
    const lt = lockTimes({ kind: "instant", nowMs: NOW });
    // Observed from a plain Fiber node paying a hosted pocket: 12.5 days out.
    expect(NOW + 12.5 * DAY).toBeLessThanOrEqual(lt.payeeMaxTlcExpiryMs);
    expect(NOW + MAX_TLC_EXPIRY_LIMIT_MS).toBeLessThanOrEqual(lt.payeeMaxTlcExpiryMs);
    // Our own pockets still pay with a short limit.
    expect(lt.payerTlcExpiryLimitMs).toBe(3 * DAY);
  });
});

describe("trampoline margin on a release hub", () => {
  test("covers Fiber's release-build trampoline budget: 3 × 4 h + 160 min per hop, plus a 4 h reserve", () => {
    const HOUR = 3_600_000;
    const releaseMin = (4 * HOUR * 2) / 3;
    expect(TRAMPOLINE_MARGIN_MS).toBeGreaterThanOrEqual(3 * 4 * HOUR + releaseMin + 4 * HOUR);
  });
  test("the longest hold still fits Fiber's 14-day cap with the margin", () => {
    expect(MAX_HOLD_DEADLINE_MS + 24 * 3_600_000 + TRAMPOLINE_MARGIN_MS).toBeLessThanOrEqual(MAX_TLC_EXPIRY_LIMIT_MS);
  });
});
