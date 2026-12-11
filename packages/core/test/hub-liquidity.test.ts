/** Audit 09 P2-5: the hub's CKB in a pocket channel fits what the pocket is for, and is bounded. */
import { describe, expect, test } from "vitest";
import { hubCkbContribution, hubLiquidityLimits, hubSendRoom, HUB_MIN_SIDE_SHANNONS } from "../src/hub-liquidity.js";

const CKB = 100_000_000n;

describe("the hub's contribution to a pocket channel", () => {
  test("a fan who only pays locks at most their own funding of the hub's, capped at 200 CKB (was 1,000)", () => {
    expect(hubCkbContribution("fan", 200n * CKB)).toBe(200n * CKB);
    expect(hubCkbContribution("fan", 5_000n * CKB)).toBe(200n * CKB);
  });

  test("a creator, and her helper, get room to be paid: twice their funding, at most 1,000 CKB", () => {
    expect(hubCkbContribution("creator", 200n * CKB)).toBe(400n * CKB);
    expect(hubCkbContribution("creator", 500n * CKB)).toBe(1_000n * CKB);
    expect(hubCkbContribution("helper", 2_000n * CKB)).toBe(1_000n * CKB);
  });

  test("never a side below Fiber's reserve plus room, and nothing for nothing", () => {
    expect(hubCkbContribution("fan", 50n * CKB)).toBe(HUB_MIN_SIDE_SHANNONS);
    expect(hubCkbContribution("fan", 0n)).toBe(0n);
    expect(hubCkbContribution("fan", 200n * CKB, { creatorMax: 0n, fanMax: 0n })).toBe(0n);
  });

  test("the ratio of hub money to pocket money is bounded for every use", () => {
    for (const use of ["fan", "creator", "helper"] as const) {
      for (const funding of [200n, 300n, 500n, 1_000n, 10_000n].map((c) => c * CKB)) {
        expect(hubCkbContribution(use, funding) <= 2n * funding).toBe(true);
      }
    }
  });

  test("limits come from whole-CKB settings; junk keeps the defaults", () => {
    expect(hubLiquidityLimits({ HUB_POCKET_CREATOR_MAX_CKB: "600", HUB_POCKET_FAN_MAX_CKB: "0" })).toEqual({ creatorMax: 600n * CKB, fanMax: 0n });
    expect(hubLiquidityLimits({ HUB_POCKET_CREATOR_MAX_CKB: "-1", HUB_POCKET_FAN_MAX_CKB: "lots" })).toEqual({ creatorMax: 1_000n * CKB, fanMax: 200n * CKB });
  });
});

describe("what the hub can still send into a pocket (creator audit #3)", () => {
  test("a payment already held in the channel is not room: 137.66 CKB with 99 held leaves 38.66", () => {
    // The dev hub's channel 0x58385030… on 11 Dec, as the creator's pocket saw it.
    expect(hubSendRoom({ remote_balance: `0x${(13_766_000_000n).toString(16)}`, received_tlc_balance: `0x${(9_900_000_000n).toString(16)}` })).toBe(3_866_000_000n);
    expect(hubSendRoom({ remote_balance: "0x64", received_tlc_balance: "0xc8" })).toBe(0n);
    expect(hubSendRoom({ remote_balance: "0x64" })).toBe(100n);
  });
});
