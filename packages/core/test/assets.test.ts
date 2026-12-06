import { describe, expect, it } from "vitest";
import { ASSET_INFO, assetOf, formatAmount } from "../src/assets.js";

describe("assets", () => {
  it("labels amounts with their asset", () => {
    expect(formatAmount(123_450_000_000n, "ckb")).toBe("1,234.5 CKB");
    expect(formatAmount(300_000_000n, "rusd")).toBe("3 RUSD");
  });
  it("reads anything unknown as CKB, the asset every older record is in", () => {
    expect(assetOf("rusd")).toBe("rusd");
    expect(assetOf("usdt")).toBe("ckb");
    expect(assetOf(null)).toBe("ckb");
  });
  it("knows RUSD is pegged to the dollar and CKB floats", () => {
    expect(ASSET_INFO.rusd.peg).toBe("USD");
    expect(ASSET_INFO.ckb.peg).toBeNull();
  });
});
