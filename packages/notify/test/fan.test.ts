import { describe, expect, test } from "vitest";
import { NOTIFY_KIND_GROUP, notifyDecision, notifyPrefsFromJson } from "@tsunagu/core";
import { FAN_KINDS } from "../src/fan.js";

describe("a payer's own-money notifications (ADR-194)", () => {
  test("every kind belongs to the 'Things you paid for' group, so it can be turned off there", () => {
    for (const k of FAN_KINDS) expect(NOTIFY_KIND_GROUP[k]).toBe("yours");
  });

  test("they are sent by default and muted when the group is off", () => {
    const noon = new Date("2026-12-10T12:00:00Z");
    for (const k of FAN_KINDS) {
      expect(notifyDecision(notifyPrefsFromJson(null), k, noon)).toBe("send");
      expect(notifyDecision(notifyPrefsFromJson({ off: ["yours"], quietHours: false, timeZone: "UTC" }), k, noon)).toBe("skip");
    }
  });
});
