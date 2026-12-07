/**
 * Group order or goal lifecycle (LLD §5.2). Every fact is recomputed from hub reads.
 */

export type CampaignState = "draft" | "open" | "filled" | "settling" | "partial" | "complete" | "closing" | "refunded";

export interface CampaignFacts {
  /** Participants whose hold the hub reads as Received. */
  readonly heldCount: number;
  readonly targetCount: number;
  /** For a goal: the sum held (or settled) and the amount it must reach. Absent for group orders. */
  readonly heldAmount?: bigint;
  readonly targetAmount?: bigint;
  readonly deadlinePassed: boolean;
  readonly creatorConfirmed: boolean;
  readonly closedEarly: boolean;
  /** During settlement: holds the hub reads as Paid, still settling, or failed to settle. */
  readonly holdsPaid: number;
  readonly holdsSettling: number;
  readonly holdsFailedToSettle: number;
  /** During closing: holds not yet cancelled back to their payers. */
  readonly holdsOpen: number;
}

export function nextCampaignState(current: CampaignState, f: CampaignFacts): CampaignState {
  switch (current) {
    case "draft":
    case "complete":
    case "refunded":
      return current; // draft leaves only by an explicit publish
    case "open":
      if (f.deadlinePassed || f.closedEarly) return "closing";
      return reached(f) ? "filled" : "open";
    case "filled":
      if (f.creatorConfirmed) return "settling";
      return f.deadlinePassed || f.closedEarly ? "closing" : "filled";
    case "settling":
    case "partial":
      if (f.holdsPaid >= f.heldCount && f.heldCount > 0) return "complete";
      if (f.holdsSettling === 0 && f.holdsFailedToSettle > 0) return "partial";
      return current;
    case "closing":
      return f.holdsOpen === 0 ? "refunded" : "closing";
  }
}

/**
 * Whether an order still running takes no more joins: the reconciler has read it as filled, or what
 * is held already meets its target (a group order's people, a goal's amount) before the next read.
 * Screens use this, so none of them offers a join, or "0 to go", once every place is taken.
 */
export function isFull(o: { readonly status: CampaignState; readonly joined: number; readonly target: number; readonly heldAmount: string | bigint; readonly targetAmount: string | bigint | null }): boolean {
  if (o.status === "filled") return true;
  if (o.status !== "open") return false;
  if (o.targetAmount !== null) return BigInt(o.heldAmount) >= BigInt(o.targetAmount);
  return o.target > 0 && o.joined >= o.target;
}

/** A group order fills on people; a goal fills on the amount held. */
function reached(f: CampaignFacts): boolean {
  if (f.targetAmount !== undefined) return (f.heldAmount ?? 0n) >= f.targetAmount;
  return f.heldCount >= f.targetCount;
}
