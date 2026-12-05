import { describe, expect, test } from "vitest";
import { askConfigFromJson, askConfigToJson, bookableSlots, defaultAskConfig, requestDeadline, validateAskConfig, validateBrief, type AskConfig } from "../src/blocks.js";

const KEY = `02${"ab".repeat(32)}`;
const NOW = Date.parse("2026-12-05T00:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const booking = (slots: string[], sessionMinutes = 60): AskConfig => ({ ...defaultAskConfig(KEY), kind: "booking", slots, sessionMinutes });
const at = (ms: number) => new Date(NOW + ms).toISOString();

describe("requests: questions, commissions, bookings", () => {
  test("an old question config without a kind still reads as a question", () => {
    const old = { price: "1000000000", daysToAnswer: 7, maxOpen: 5, creatorPledgeKey: KEY };
    expect(askConfigFromJson(old)?.kind).toBe("question");
    expect(askConfigFromJson(askConfigToJson(booking([at(DAY)])))?.slots).toEqual([at(DAY)]);
  });
  test("a commission's deadline is its days to deliver; a booking's is the session end plus a day", () => {
    expect(requestDeadline({ ...defaultAskConfig(KEY), kind: "commission", daysToAnswer: 5 }, NOW)).toBe(NOW + 5 * DAY);
    expect(requestDeadline(booking([], 90), NOW, NOW + 2 * DAY)).toBe(NOW + 2 * DAY + 90 * 60_000 + DAY);
  });
  test("bookings need future, distinct times whose hold fits within 12 days", () => {
    expect(validateAskConfig(booking([at(2 * DAY), at(3 * DAY)]), NOW).ok).toBe(true);
    expect(validateAskConfig(booking([]), NOW)).toMatchObject({ ok: false, field: "slots" });
    expect(validateAskConfig(booking([at(-HOUR)]), NOW)).toMatchObject({ ok: false, field: "slots" });
    expect(validateAskConfig(booking([at(DAY), at(DAY)]), NOW)).toMatchObject({ ok: false, field: "slots" });
    expect(validateAskConfig(booking([at(11 * DAY)]), NOW)).toMatchObject({ ok: false, field: "slots" });
    expect(validateAskConfig(booking([at(DAY)], 2), NOW)).toMatchObject({ ok: false, field: "sessionMinutes" });
    expect(validateAskConfig(booking(["not a date"]), NOW)).toMatchObject({ ok: false, field: "slots" });
  });
  test("only future slots whose hold still fits are bookable", () => {
    const c = booking([at(-HOUR), at(DAY), at(11 * DAY + HOUR)]);
    expect(bookableSlots(c, NOW)).toEqual([at(DAY)]);
  });
  test("a commission needs a brief of up to 1000 characters; a booking's note is optional", () => {
    expect(validateBrief("commission", "").ok).toBe(false);
    expect(validateBrief("commission", "x".repeat(1000)).ok).toBe(true);
    expect(validateBrief("commission", "x".repeat(1001)).ok).toBe(false);
    expect(validateBrief("booking", "").ok).toBe(true);
    expect(validateBrief("question", "x".repeat(501)).ok).toBe(false);
  });
});
