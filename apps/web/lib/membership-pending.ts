import { nextPeriodEnd } from "@tsunagu/core";

/** What a membership row needs to decide what its pending join or renewal payment means. */
export interface PendingMembership {
  renewalRequestId: string | null;
  currentPeriodEnd: Date | null;
  monthsPaid: number;
}

/** What to write to the row once its payment's status is known, or null to leave it as it is. */
export type PendingPatch =
  | { kind: "month"; currentPeriodEnd: Date; monthsPaid: number }
  | { kind: "clear" }
  | null;

/**
 * The outcome of a membership's pending payment: a paid one adds a month from the later of now and
 * the current period's end, a payment that will never land clears the pending request, and anything
 * still on its way changes nothing.
 */
export function pendingPatch(row: PendingMembership, status: string | null | undefined, nowMs: number): PendingPatch {
  if (!row.renewalRequestId || !status) return null;
  if (status === "paid") {
    return { kind: "month", currentPeriodEnd: new Date(nextPeriodEnd(row.currentPeriodEnd?.getTime() ?? null, nowMs)), monthsPaid: row.monthsPaid + 1 };
  }
  if (status === "failed" || status === "expired" || status === "refunded") return { kind: "clear" };
  return null;
}
