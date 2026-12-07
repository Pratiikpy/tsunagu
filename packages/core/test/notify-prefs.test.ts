import { describe, expect, test } from "vitest";
import { DEFAULT_NOTIFY_PREFS, goesBackSoon, notifyDecision, notifyPrefsFromJson, savedTimeZone } from "../src/notify-prefs.js";

describe("notification preferences", () => {
  test("a group turned off is skipped; others send; unknown kinds always send", () => {
    const prefs = notifyPrefsFromJson({ off: ["supporters"], quietHours: false, timeZone: "UTC" });
    const noon = new Date("2026-12-06T12:00:00Z");
    expect(notifyDecision(prefs, "supporters.daily", noon)).toBe("skip");
    expect(notifyDecision(prefs, "payment.waiting", noon)).toBe("send");
    expect(notifyDecision(prefs, "something.new", noon)).toBe("send");
  });
  test("quiet hours hold pushes from 23:00 to 07:00 in the person's own time zone", () => {
    const manila = notifyPrefsFromJson({ quietHours: true, timeZone: "Asia/Manila" });
    expect(notifyDecision(manila, "request.new", new Date("2026-12-06T16:00:00Z"))).toBe("later"); // 00:00 Manila
    expect(notifyDecision(manila, "request.new", new Date("2026-12-06T23:30:00Z"))).toBe("send"); // 07:30 Manila
    expect(notifyDecision(manila, "request.new", new Date("2026-12-06T14:59:00Z"))).toBe("send"); // 22:59 Manila
    expect(notifyDecision(manila, "request.new", new Date("2026-12-06T15:00:00Z"))).toBe("later"); // 23:00 Manila
    // Money waiting comes through anyway: it goes back if not accepted in time.
    expect(notifyDecision(manila, "payment.waiting", new Date("2026-12-06T16:00:00Z"))).toBe("send");
  });
  test("bad input falls back to safe defaults", () => {
    expect(notifyPrefsFromJson(null)).toEqual(DEFAULT_NOTIFY_PREFS);
    expect(notifyPrefsFromJson({ off: ["nope", "filled", "filled"], timeZone: "Not/AZone" })).toEqual({ off: ["filled"], quietHours: true, timeZone: "UTC" });
  });
  test("sales, requests closing and money going back belong to the groups Settings shows; money going back ignores quiet hours", () => {
    const night = new Date("2026-12-06T16:00:00Z"); // 00:00 in Manila
    const manila = notifyPrefsFromJson({ off: ["sales"], quietHours: true, timeZone: "Asia/Manila" });
    expect(notifyDecision(manila, "sale.new", night)).toBe("skip");
    expect(notifyDecision(manila, "request.closing", night)).toBe("later");
    expect(notifyDecision(manila, "payment.expiring", night)).toBe("send");
    expect(notifyDecision(notifyPrefsFromJson({ off: ["deadlines"], quietHours: false, timeZone: "UTC" }), "request.closing", night)).toBe("skip");
  });
  test("a saved time zone is read back; none saved, or an invalid one, reads as none", () => {
    expect(savedTimeZone({ timeZone: "Asia/Manila" })).toBe("Asia/Manila");
    expect(savedTimeZone({ off: [], quietHours: true })).toBeNull();
    expect(savedTimeZone(null)).toBeNull();
    expect(savedTimeZone({ timeZone: "Not/AZone" })).toBeNull();
  });
  test("going back soon: the last 2 hours, or the last quarter of a shorter window", () => {
    const now = Date.parse("2026-12-07T12:00:00Z");
    const at = (ms: number) => new Date(now + ms).toISOString();
    expect(goesBackSoon({ since: at(-6 * 86_400_000), returnsAt: at(3_600_000) }, now)).toBe(true);
    expect(goesBackSoon({ since: at(-6 * 86_400_000), returnsAt: at(3 * 3_600_000) }, now)).toBe(false);
    expect(goesBackSoon({ since: at(-50 * 60_000), returnsAt: at(10 * 60_000) }, now)).toBe(true);
    expect(goesBackSoon({ since: at(-30 * 60_000), returnsAt: at(30 * 60_000) }, now)).toBe(false);
    expect(goesBackSoon({ since: at(-60_000), returnsAt: null }, now)).toBe(false);
    expect(goesBackSoon({ since: at(-60_000), returnsAt: at(-1) }, now)).toBe(false);
  });
});
