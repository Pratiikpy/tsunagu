import { describe, expect, it } from "vitest";
import { hasPerks, membershipState } from "@tsunagu/core";
import { pendingPatch } from "../lib/membership-pending";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 11, 0, 0, 0);
/** The row the audit found: a paid join that nobody had read yet (months 0, no period, a request). */
const joined = { renewalRequestId: "01a26257-7ee4-73f7-9a5a-d5368ee255eb", currentPeriodEnd: null, monthsPaid: 0 };

function counts(row: { monthsPaid: number; currentPeriodEnd: Date | null }): boolean {
  return hasPerks(membershipState({ everPaid: row.monthsPaid > 0, cancelled: false, periodEnd: row.currentPeriodEnd?.getTime() ?? 0, now }));
}

describe("a membership's pending payment", () => {
  it("leaves a paid join uncounted until it is applied (the creator saw 0 members)", () => {
    expect(counts(joined)).toBe(false);
  });
  it("adds the first month once the hub reads it paid, so the member counts", () => {
    const patch = pendingPatch(joined, "paid", now);
    expect(patch?.kind).toBe("month");
    if (patch?.kind !== "month") return;
    expect(patch.monthsPaid).toBe(1);
    expect(patch.currentPeriodEnd.getTime()).toBeGreaterThan(now + 27 * DAY);
    expect(counts({ monthsPaid: patch.monthsPaid, currentPeriodEnd: patch.currentPeriodEnd })).toBe(true);
  });
  it("continues the current month on a renewal paid before it ends", () => {
    const end = new Date(now + 2 * DAY);
    const patch = pendingPatch({ renewalRequestId: "r", currentPeriodEnd: end, monthsPaid: 3 }, "paid", now);
    expect(patch?.kind === "month" && patch.currentPeriodEnd.getTime()).toBeGreaterThan(end.getTime() + 27 * DAY);
    expect(patch?.kind === "month" && patch.monthsPaid).toBe(4);
  });
  it("clears a payment that will never land, and changes nothing while one is on its way", () => {
    for (const s of ["failed", "expired", "refunded"]) expect(pendingPatch(joined, s, now)).toEqual({ kind: "clear" });
    for (const s of ["open", "waiting", "held", null, undefined]) expect(pendingPatch(joined, s, now)).toBeNull();
  });
  it("does nothing for a row with no pending payment", () => {
    expect(pendingPatch({ ...joined, renewalRequestId: null }, "paid", now)).toBeNull();
  });
});
