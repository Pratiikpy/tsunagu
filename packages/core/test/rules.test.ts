import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
// @ts-expect-error -- a plain Node script with no types; the test only calls its exported functions.
import { appRouteSegments } from "../../../scripts/app-routes.mjs";
import { APP_ROUTE_SEGMENTS } from "../src/app-routes.js";
import { holdFinalExpiryDelta, lockTimes, MAX_HOLD_DEADLINE_MS, MAX_TLC_EXPIRY_LIMIT_MS, RESERVED_HANDLES, suggestHandle, TRAMPOLINE_MARGIN_MS, validateGroupOrder, validateHandle, validateMessage, MAX_OPEN_HOLDS_PER_CREATOR, HUB_CONTRIBUTIONS_PER_ACCOUNT, hubContributionAllowed } from "../src/rules.js";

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
  test("a name with no letter or digit is refused (three spaces typed became ___)", () => {
    expect(validateHandle("___")).toEqual({ ok: false, field: "handle", reason: "Use at least one letter or number" });
    expect(validateHandle("_".repeat(30)).ok).toBe(false);
    expect(validateHandle("_a_").ok).toBe(true);
    expect(validateHandle("_or_11__").ok).toBe(true);
  });
  test("the audit's claimable app pages are reserved", () => {
    for (const route of ["money", "look", "clubs", "helper", "settle", "bill", "asks", "embed", "overlay", "shop_orders"]) {
      expect(validateHandle(route)).toEqual({ ok: false, field: "handle", reason: "This name belongs to a Tsunagu page. Try another" });
    }
  });
});

describe("a typed name made into a link", () => {
  test("spaces and symbols are turned into a name a link can carry", () => {
    expect(suggestHandle("hana shop!")).toBe("hana_shop");
    expect(suggestHandle("  Hana's Sticker-Shop  ")).toBe("hanas_sticker_shop");
    expect(suggestHandle("tsunagu/mika.draws")).toBe("mika_draws");
    expect(suggestHandle("__a  b__")).toBe("a_b");
  });
  test("a valid name is left as it is, a long one is cut to 30", () => {
    expect(suggestHandle("mika_draws")).toBe("mika_draws");
    expect(suggestHandle("a".repeat(40))).toBe("a".repeat(30));
    expect(suggestHandle(`${"a".repeat(29)} b`)).toBe("a".repeat(29));
  });
  test("nothing usable is an empty name", () => {
    expect(suggestHandle("!!! ")).toBe("");
    expect(suggestHandle("ハナ")).toBe("");
  });
});

describe("the app's own routes are reserved, read from the route folders", () => {
  test("the generated list matches apps/web/app and apps/web/public today (run `node scripts/app-routes.mjs` if not)", () => {
    expect([...APP_ROUTE_SEGMENTS]).toEqual(appRouteSegments());
  });
  test("every top-level route a handle could spell is refused", () => {
    const routes = appRouteSegments() as string[];
    expect(routes.length).toBeGreaterThan(10);
    for (const route of routes) expect(RESERVED_HANDLES.has(route), route).toBe(true);
  });
  test("a new route folder is picked up, private and dynamic folders are not", () => {
    const app = mkdtempSync(join(tmpdir(), "routes-app-"));
    const pub = mkdtempSync(join(tmpdir(), "routes-public-"));
    for (const dir of ["gifts", "shop-orders", "_ui", "[handle]", "(group)", "@slot"]) mkdirSync(join(app, dir));
    mkdirSync(join(pub, "art"));
    expect(appRouteSegments(app, pub)).toEqual(["art", "gifts", "shop_orders"]);
  });
});

describe("group order", () => {
  const base = { target: 30, deadlineMs: NOW + 3 * DAY, nowMs: NOW, unitPrice: 350n * 100_000_000n, dustLimit: 61n * 100_000_000n,
    freeReceivingRoom: 20_000n * 100_000_000n, openHolds: 0 };
  test("a reasonable order passes", () => {
    expect(validateGroupOrder(base)).toEqual({ ok: true });
  });
  test("target 2–60: no more places than a pocket can hold at once (audit 05, P2-16)", () => {
    expect(validateGroupOrder({ ...base, target: 1 }).ok).toBe(false);
    expect(validateGroupOrder({ ...base, target: MAX_OPEN_HOLDS_PER_CREATOR + 1 }).ok).toBe(false);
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

describe("hub liquidity caps (audit 06, M3)", () => {
  test("an account gets the hub's tokens for its main pocket and its helper, not a third time in the window", () => {
    expect(hubContributionAllowed({ accountRecent: 0, lastDay: 0, perDay: 40 })).toBe(true);
    expect(hubContributionAllowed({ accountRecent: 1, lastDay: 0, perDay: 40 })).toBe(true);
    expect(hubContributionAllowed({ accountRecent: HUB_CONTRIBUTIONS_PER_ACCOUNT, lastDay: 0, perDay: 40 })).toBe(false);
  });
  test("a crowd of new accounts stops at the day's cap", () => {
    expect(hubContributionAllowed({ accountRecent: 0, lastDay: 39, perDay: 40 })).toBe(true);
    expect(hubContributionAllowed({ accountRecent: 0, lastDay: 40, perDay: 40 })).toBe(false);
    expect(hubContributionAllowed({ accountRecent: 0, lastDay: 0, perDay: 0 })).toBe(false);
  });
});
