import { describe, expect, test } from "vitest";
import { DEFAULT_NOTIFY_PREFS, notifyDecision, notifyPrefsFromJson } from "../src/notify-prefs.js";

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
});
