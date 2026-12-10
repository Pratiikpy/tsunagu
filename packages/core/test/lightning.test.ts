import { describe, expect, it } from "vitest";
import {
  cchFanPaid, cchFee, cchNumber, cchOrderProblem, cchPayerStatus, lightningAmountProblem, lightningFanState, lightningFinal, lightningInvoiceTerms,
  LIGHTNING_FINAL_EXPIRY_DELTA_MS, LIGHTNING_MAX_FEE_SHARE, LIGHTNING_MAX_FINAL_EXPIRY_DELTA_MS, lightningFeeAcceptable, MAX_LIGHTNING_SATS, satsFor,
  smallestLightningPrice, smallestLightningSats,
} from "../src/lightning.js";
import { ASSET_INFO, assetOf, formatAmount, formatUnits, priceAssetOf } from "../src/assets.js";
import { formatBalance, formatPrice } from "../src/display.js";
import { worthInCurrency } from "../src/asset-totals.js";
import { ckbEquivalent } from "../src/supporters.js";

describe("wBTC as an asset", () => {
  it("is counted in whole sats", () => {
    expect(ASSET_INFO.wbtc.decimals).toBe(0);
    expect(formatAmount(50_000n, "wbtc")).toBe("50,000 sats");
    expect(formatAmount(1n, "wbtc")).toBe("1 sat");
    expect(formatAmount(0n, "wbtc")).toBe("0 sats");
    expect(formatUnits(1_234_567n, "wbtc")).toBe("1,234,567");
  });
  it("never rounds a sats price or balance like an eight-decimal amount", () => {
    expect(formatPrice(50_250n, "wbtc")).toBe("50,250 sats");
    expect(formatBalance(9n, "wbtc")).toBe("9 sats");
    // The same base units in CKB are a tiny fraction.
    expect(formatPrice(50_250n, "ckb")).toBe("≈ 0.01 CKB");
  });
  it("is stored and read back, but is never a block's pricing asset", () => {
    expect(assetOf("wbtc")).toBe("wbtc");
    expect(priceAssetOf("wbtc")).toBe("ckb");
    expect(priceAssetOf("rusd")).toBe("rusd");
  });
  it("is worth its sats at the BTC price stored with the payment", () => {
    expect(worthInCurrency(100_000n, "wbtc", { usd: 0.004 }, "usd", { usd: 90_000 })).toBeCloseTo(90, 6);
    expect(worthInCurrency(100_000n, "wbtc", { usd: 0.004 }, "usd", null)).toBeNull();
  });
  it("counts toward supporter levels in CKB at both stored prices", () => {
    // 100,000 sats at $90,000/BTC is $90; at $0.005/CKB that is 18,000 CKB.
    expect(ckbEquivalent(100_000n, "wbtc", 0.005, 90_000)).toBe(18_000n * 100_000_000n);
    expect(ckbEquivalent(100_000n, "wbtc", 0.005, null)).toBeNull();
  });
});

describe("Lightning invoice terms (gate a rules)", () => {
  it("keeps the final expiry delta inside the 11 h the trampoline hub allows", () => {
    expect(LIGHTNING_FINAL_EXPIRY_DELTA_MS).toBeLessThanOrEqual(LIGHTNING_MAX_FINAL_EXPIRY_DELTA_MS);
    expect(lightningInvoiceTerms(3600, 1800).finalExpiryDeltaMs).toBe(8 * 3_600_000);
  });
  it("needs the expiry strictly above the CCH minimum, with room for the time the swap takes to start", () => {
    expect(() => lightningInvoiceTerms(1800, 1800)).toThrow(/at least 1860 s/);
    expect(() => lightningInvoiceTerms(1859, 1800)).toThrow(RangeError);
    expect(lightningInvoiceTerms(1860, 1800).expirySeconds).toBe(1860);
    expect(lightningInvoiceTerms(360, 300).expirySeconds).toBe(360);
  });
  it("refuses settings that are not whole seconds", () => {
    expect(() => lightningInvoiceTerms(0, 0)).toThrow(RangeError);
    expect(() => lightningInvoiceTerms(3600.5, 1800)).toThrow(RangeError);
    expect(() => lightningInvoiceTerms(3600, -1)).toThrow(RangeError);
  });
});

describe("the CCH fee", () => {
  it("matches what the spike's CCH charged", () => {
    // Default 100 sats + 0.3%: 50,000 → 250; 30,000 → 190 (gate a); base 0 at 0.3%: 10,000 → 30 (case I).
    expect(cchFee(50_000n, 100n, 3000n)).toBe(250n);
    expect(cchFee(30_000n, 100n, 3000n)).toBe(190n);
    expect(cchFee(10_000n, 0n, 3000n)).toBe(30n);
  });
  it("rounds the rate part down, as Fiber does", () => {
    expect(cchFee(333n, 0n, 3000n)).toBe(0n);
    expect(cchFee(334n, 0n, 3000n)).toBe(1n);
  });
});

describe("prices in sats", () => {
  const prices = { usdPerCkb: 0.004, usdPerBtc: 100_000 };
  it("converts CKB and RUSD at the dollar prices, rounding up for the creator", () => {
    // 100 CKB = $0.40 = 400 sats at $100,000/BTC.
    expect(satsFor(100n * 100_000_000n, "ckb", prices)).toBe(400n);
    // 5 RUSD = $5 = 5,000 sats.
    expect(satsFor(5n * 100_000_000n, "rusd", prices)).toBe(5000n);
    // 1 shannon is a tiny fraction of a sat: rounded up to one.
    expect(satsFor(1n, "ckb", prices)).toBe(1n);
    expect(satsFor(0n, "rusd", prices)).toBe(0n);
  });
  it("takes sats as they are", () => {
    expect(satsFor(777n, "wbtc", { usdPerCkb: null, usdPerBtc: null })).toBe(777n);
  });
  it("refuses without the prices it needs", () => {
    expect(satsFor(100n, "ckb", { usdPerCkb: null, usdPerBtc: 100_000 })).toBeNull();
    expect(satsFor(100n, "rusd", { usdPerCkb: 0.004, usdPerBtc: null })).toBeNull();
    expect(satsFor(100n, "ckb", { usdPerCkb: 0.004, usdPerBtc: 0 })).toBeNull();
  });
  it("bounds a single Lightning payment", () => {
    expect(lightningAmountProblem(0n)).toMatch(/less than one sat/);
    expect(lightningAmountProblem(1n)).toBeNull();
    expect(lightningAmountProblem(5_000_000n)).toBeNull();
    expect(lightningAmountProblem(5_000_001n)).toMatch(/more than one Lightning payment/);
  });
});

describe("checking the CCH's order", () => {
  const hash = `0x${"ab".repeat(32)}`;
  const order = { payment_hash: hash, amount_sats: "0xc44a", fee_sats: "0xfa", status: "Pending", incoming_invoice: { Lightning: "lnbcrt502500n1..." } };
  it("accepts the spike's order: 50,250 to pay, 250 of it the fee, 50,000 to the creator", () => {
    expect(cchNumber("0xc44a")).toBe(50_250n);
    expect(cchOrderProblem(order, { paymentHash: hash, sats: 50_000n, maxFeeSats: 250n })).toBeNull();
  });
  it("refuses an order for another amount, another hash, too high a fee, or with no invoice", () => {
    expect(cchOrderProblem(order, { paymentHash: hash, sats: 49_999n, maxFeeSats: 250n })).toMatch(/not 49999/);
    expect(cchOrderProblem(order, { paymentHash: `0x${"cd".repeat(32)}`, sats: 50_000n, maxFeeSats: 250n })).toMatch(/another payment/);
    expect(cchOrderProblem(order, { paymentHash: hash, sats: 50_000n, maxFeeSats: 249n })).toMatch(/above/);
    expect(cchOrderProblem({ ...order, incoming_invoice: {} }, { paymentHash: hash, sats: 50_000n, maxFeeSats: 250n })).toMatch(/no Lightning/);
    expect(cchOrderProblem({ ...order, fee_sats: "nope" }, { paymentHash: hash, sats: 50_000n, maxFeeSats: 250n })).toMatch(/unreadable/);
  });
});

describe("what the fan sees", () => {
  const base = { cch: "Pending", request: "open", fanPaid: false, expired: false };
  it("follows the swap from unpaid to paid", () => {
    expect(lightningFanState(base)).toBe("awaiting");
    expect(lightningFanState({ ...base, cch: "IncomingAccepted", fanPaid: true })).toBe("on-its-way");
    expect(lightningFanState({ ...base, cch: "OutgoingInFlight", fanPaid: true, request: "waiting" })).toBe("waiting-for-creator");
    expect(lightningFanState({ ...base, cch: "Success", fanPaid: true })).toBe("paid");
    expect(lightningFanState({ ...base, cch: "OutgoingInFlight", fanPaid: true, request: "paid" })).toBe("paid");
  });
  it("says refunded only when the fan had paid, and expired when nobody did", () => {
    expect(lightningFanState({ ...base, cch: "Failed", fanPaid: true })).toBe("refunded");
    expect(lightningFanState({ ...base, cch: "Failed" })).toBe("expired");
    expect(lightningFanState({ ...base, expired: true })).toBe("expired");
    expect(lightningFanState({ ...base, cch: null, request: "expired" })).toBe("expired");
  });
  it("keeps a paid fan on its way while the creator's side is still settling, until the expiry", () => {
    expect(lightningFanState({ ...base, cch: "OutgoingInFlight", fanPaid: true, request: "failed" })).toBe("on-its-way");
    expect(lightningFanState({ ...base, cch: "OutgoingInFlight", fanPaid: true, request: "failed", expired: true })).toBe("refunded");
  });
  it("reads the CCH's order as the payer's side of the request, failing only on the order's own Failed", () => {
    expect(cchPayerStatus("Pending")).toBeNull();
    expect(cchPayerStatus("IncomingAccepted")).toBe("Inflight");
    expect(cchPayerStatus("OutgoingInFlight")).toBe("Inflight");
    expect(cchPayerStatus("OutgoingSuccess")).toBe("Success");
    expect(cchPayerStatus("Success")).toBe("Success");
    expect(cchPayerStatus("Failed")).toBe("Failed");
    expect(cchPayerStatus(undefined)).toBeNull();
  });
  it("knows which states are final and when the fan's money is held", () => {
    expect(["paid", "refunded", "expired"].every((s) => lightningFinal(s as never))).toBe(true);
    expect(lightningFinal("awaiting")).toBe(false);
    expect(cchFanPaid("IncomingAccepted")).toBe(true);
    expect(cchFanPaid("Pending")).toBe(false);
    expect(cchFanPaid(null)).toBe(false);
  });
});

describe("the Lightning fee floor (ADR-112)", () => {
  const fiberDefault = { baseFeeSats: 100n, feeRatePerMillion: 3000n };
  const devNode = { baseFeeSats: 2n, feeRatePerMillion: 3000n };
  const share = (sats: bigint, t: typeof fiberDefault) => {
    const fee = cchFee(sats, t.baseFeeSats, t.feeRatePerMillion);
    return Number(fee) / Number(sats + fee);
  };

  it("refuses the audit's 5 CKB treat: 100 sats of fee on 15 sats", () => {
    expect(lightningFeeAcceptable(15n, fiberDefault)).toBe(false);
    expect(share(15n, fiberDefault)).toBeGreaterThan(0.85);
  });

  it("puts the floor exactly where the fee reaches a fifth of the payment", () => {
    const floor = smallestLightningSats(fiberDefault)!;
    expect(lightningFeeAcceptable(floor, fiberDefault)).toBe(true);
    expect(lightningFeeAcceptable(floor - 1n, fiberDefault)).toBe(false);
    expect(share(floor, fiberDefault)).toBeLessThanOrEqual(LIGHTNING_MAX_FEE_SHARE);
    expect(share(floor - 1n, fiberDefault)).toBeGreaterThan(LIGHTNING_MAX_FEE_SHARE);
    // 100 sats base and 0.3%: at 404 sats the fee is 101, a fifth of the 505 the fan pays.
    expect(floor).toBe(404n);
  });

  it("follows the node's own terms: a 2-sat base fee allows small payments", () => {
    const floor = smallestLightningSats(devNode)!;
    expect(floor).toBe(8n);
    expect(lightningFeeAcceptable(7n, devNode)).toBe(false);
    expect(lightningFeeAcceptable(1_000n, devNode)).toBe(true);
  });

  it("stays allowed above the floor, all the way to the largest payment", () => {
    const floor = smallestLightningSats(fiberDefault)!;
    for (const s of [floor, floor + 1n, floor * 2n, 10_000n, 1_000_000n, MAX_LIGHTNING_SATS]) expect(lightningFeeAcceptable(s, fiberDefault)).toBe(true);
    expect(lightningFeeAcceptable(MAX_LIGHTNING_SATS + 1n, fiberDefault)).toBe(false);
    expect(lightningFeeAcceptable(0n, fiberDefault)).toBe(false);
  });

  it("offers nothing when the fee rate alone is over a quarter of the amount", () => {
    expect(smallestLightningSats({ baseFeeSats: 1n, feeRatePerMillion: 300_000n })).toBeNull();
    expect(smallestLightningPrice("ckb", { usdPerCkb: 0.004, usdPerBtc: 100_000 }, { baseFeeSats: 1n, feeRatePerMillion: 300_000n })).toBeNull();
  });

  it("finds the smallest price in CKB, RUSD and sats that qualifies", () => {
    const prices = { usdPerCkb: 0.004, usdPerBtc: 100_000 };
    for (const asset of ["ckb", "rusd", "wbtc"] as const) {
      const p = smallestLightningPrice(asset, prices, fiberDefault)!;
      expect(p).not.toBeNull();
      expect(lightningFeeAcceptable(satsFor(p, asset, prices)!, fiberDefault)).toBe(true);
      if (p > 1n) expect(lightningFeeAcceptable(satsFor(p - 1n, asset, prices)!, fiberDefault)).toBe(false);
    }
    expect(smallestLightningPrice("wbtc", prices, fiberDefault)).toBe(404n);
    // 404 sats at $100,000 a BTC is $0.404: 100.75 CKB at $0.004 already rounds up to 404 sats.
    const ckb = smallestLightningPrice("ckb", prices, fiberDefault)!;
    expect(Number(ckb) / 1e8).toBeGreaterThan(100.7);
    expect(Number(ckb) / 1e8).toBeLessThanOrEqual(101);
  });

  it("can't price a floor without today's rate", () => {
    expect(smallestLightningPrice("ckb", { usdPerCkb: null, usdPerBtc: 100_000 }, fiberDefault)).toBeNull();
    expect(smallestLightningPrice("rusd", { usdPerCkb: 0.004, usdPerBtc: null }, fiberDefault)).toBeNull();
    expect(smallestLightningPrice("wbtc", { usdPerCkb: null, usdPerBtc: null }, fiberDefault)).toBe(404n);
  });
});
