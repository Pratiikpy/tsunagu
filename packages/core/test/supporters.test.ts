import { describe, expect, test } from "vitest";
import { SHANNONS_PER_CKB } from "../src/money.js";
import { supporterLevel, toNextLevel } from "../src/supporters.js";

const ckb = (n: number) => BigInt(n) * SHANNONS_PER_CKB;

describe("supporter levels", () => {
  test("levels start at the exact thresholds", () => {
    expect(supporterLevel(0n).key).toBe("friend");
    expect(supporterLevel(ckb(50) - 1n).key).toBe("friend");
    expect(supporterLevel(ckb(50)).key).toBe("regular");
    expect(supporterLevel(ckb(200)).key).toBe("champion");
    expect(supporterLevel(ckb(999)).key).toBe("champion");
    expect(supporterLevel(ckb(1000)).key).toBe("patron");
    expect(supporterLevel(ckb(1_000_000)).key).toBe("patron");
  });
  test("a negative total counts as zero", () => {
    expect(supporterLevel(-5n).key).toBe("friend");
  });
  test("the distance to the next level is exact, and there is none at the top", () => {
    expect(toNextLevel(ckb(30))).toEqual({ next: expect.objectContaining({ key: "regular" }), remaining: ckb(20) });
    expect(toNextLevel(ckb(1000))).toBeNull();
  });
});
