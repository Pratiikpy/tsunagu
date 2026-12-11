import { describe, expect, test } from "vitest";
import { nextCampaignState, statementTarget, type CampaignFacts } from "../src/campaign.js";
import { GOAL_TARGET_MAX } from "../src/blocks.js";

const facts = (f: Partial<CampaignFacts>): CampaignFacts => ({
  heldCount: 0, targetCount: 10, deadlinePassed: false, creatorConfirmed: false, closedEarly: false,
  holdsPaid: 0, holdsSettling: 0, holdsFailedToSettle: 0, holdsOpen: 0, ...f,
});

describe("campaign state machine (LLD §5.2)", () => {
  test("open -> filled once held participants reach the target (recomputed from hub reads)", () => {
    expect(nextCampaignState("open", facts({ heldCount: 9 }))).toBe("open");
    expect(nextCampaignState("open", facts({ heldCount: 10 }))).toBe("filled");
  });

  test("filled -> settling when the creator confirms", () => {
    expect(nextCampaignState("filled", facts({ heldCount: 10, creatorConfirmed: true }))).toBe("settling");
  });

  test("settling -> complete when every hold is Paid; -> partial when some failed to settle", () => {
    expect(nextCampaignState("settling", facts({ heldCount: 10, holdsPaid: 10 }))).toBe("complete");
    expect(nextCampaignState("settling", facts({ heldCount: 10, holdsPaid: 8, holdsFailedToSettle: 2 }))).toBe("partial");
    expect(nextCampaignState("settling", facts({ heldCount: 10, holdsPaid: 5, holdsSettling: 5 }))).toBe("settling");
  });

  test("partial -> complete when retries succeed", () => {
    expect(nextCampaignState("partial", facts({ heldCount: 10, holdsPaid: 10 }))).toBe("complete");
  });

  test("open or filled -> closing at the deadline without confirmation, or when closed early", () => {
    expect(nextCampaignState("open", facts({ heldCount: 3, deadlinePassed: true }))).toBe("closing");
    expect(nextCampaignState("filled", facts({ heldCount: 10, deadlinePassed: true }))).toBe("closing");
    expect(nextCampaignState("open", facts({ heldCount: 3, closedEarly: true }))).toBe("closing");
  });

  test("closing -> refunded only when no hold is still open", () => {
    expect(nextCampaignState("closing", facts({ holdsOpen: 2 }))).toBe("closing");
    expect(nextCampaignState("closing", facts({ holdsOpen: 0 }))).toBe("refunded");
  });

  test("closing never reads refunded while any hold was taken (audit 05, P1-4)", () => {
    // A hold settled during closing (a confirm that raced the deadline): the fans who paid are never told "refunded".
    expect(nextCampaignState("closing", facts({ holdsOpen: 0, holdsPaid: 3 }))).toBe("complete");
    expect(nextCampaignState("closing", facts({ holdsOpen: 0, holdsPaid: 3, holdsReturned: 2 }))).toBe("partial");
    expect(nextCampaignState("closing", facts({ holdsOpen: 1, holdsPaid: 3 }))).toBe("closing");
    expect(nextCampaignState("closing", facts({ holdsOpen: 0, holdsPaid: 0, holdsReturned: 4 }))).toBe("refunded");
  });

  test("closing and settling never return to open", () => {
    expect(nextCampaignState("closing", facts({ heldCount: 0, holdsOpen: 1 }))).not.toBe("open");
    expect(nextCampaignState("settling", facts({ heldCount: 2, holdsSettling: 2 }))).not.toBe("open");
  });

  test("a confirmed creator after the deadline still settles (confirmation wins if it came first)", () => {
    expect(nextCampaignState("filled", facts({ heldCount: 10, creatorConfirmed: true, deadlinePassed: true }))).toBe("settling");
  });

  test("final states are final", () => {
    expect(nextCampaignState("complete", facts({ deadlinePassed: true }))).toBe("complete");
    expect(nextCampaignState("refunded", facts({ heldCount: 10 }))).toBe("refunded");
  });
});

describe("goal (fills on amount, not people)", () => {
  const base = { heldCount: 3, targetCount: Number.MAX_SAFE_INTEGER, deadlinePassed: false, creatorConfirmed: false, closedEarly: false, holdsPaid: 0, holdsSettling: 0, holdsFailedToSettle: 0, holdsOpen: 3 };
  test("stays open below the target amount and fills at it", () => {
    expect(nextCampaignState("open", { ...base, heldAmount: 99n, targetAmount: 100n })).toBe("open");
    expect(nextCampaignState("open", { ...base, heldAmount: 100n, targetAmount: 100n })).toBe("filled");
  });
  test("a deadline passing unreached closes it", () => {
    expect(nextCampaignState("open", { ...base, heldAmount: 50n, targetAmount: 100n, deadlinePassed: true })).toBe("closing");
  });
});

describe("an order's target in its oracle statement (audit 05, P3-6)", () => {
  test("the largest goal fits a JSON number exactly", () => {
    expect(statementTarget(GOAL_TARGET_MAX)).toBe(100_000_000_000_000);
    expect(BigInt(statementTarget(GOAL_TARGET_MAX))).toBe(GOAL_TARGET_MAX);
    expect(statementTarget(60)).toBe(60);
  });
  test("a target a number can't hold exactly is refused, never signed rounded", () => {
    expect(() => statementTarget(2n ** 53n)).toThrow(RangeError);
    expect(() => statementTarget(-1n)).toThrow(RangeError);
  });
});
