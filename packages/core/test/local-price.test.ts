import { describe, expect, test } from "vitest";
import { applyLocalPricing, formatLocalMinor, localPricingFromJson, localToShannons, parseLocal } from "../src/local-price.js";

describe("local prices", () => {
  test("parses amounts in each currency's minor units", () => {
    expect(parseLocal("12.5", "php")).toBe(1250n);
    expect(parseLocal("1,200", "jpy")).toBe(1200n);
    expect(() => parseLocal("12.5", "jpy")).toThrow();
    expect(() => parseLocal("-3", "usd")).toThrow();
    expect(() => parseLocal("1.234", "usd")).toThrow();
    expect(formatLocalMinor(1250n, "php")).toBe("12.50");
    expect(formatLocalMinor(5n, "usd")).toBe("0.05");
    expect(formatLocalMinor(1200n, "jpy")).toBe("1200");
  });
  test("converts to shannons at the rate, rounding up so the creator never gets less", () => {
    // ₱100 at ₱0.5 per CKB = 200 CKB.
    expect(localToShannons(10_000n, "php", 0.5)).toBe(200n * 100_000_000n);
    // $1 at $0.003 per CKB = 333.33333334 CKB (rounded up).
    expect(localToShannons(100n, "usd", 0.003)).toBe(33_333_333_334n);
    expect(() => localToShannons(100n, "usd", 0)).toThrow();
    expect(() => localToShannons(100n, "usd", Number.NaN)).toThrow();
  });
  test("applies to the fields a config has, including lists, and ignores others", () => {
    const local = localPricingFromJson({ currency: "php", fields: { price: "10000", amounts: ["5000", "10000"], bogus: "1" } })!;
    const out = applyLocalPricing({ price: 1n, amounts: [1n, 2n], title: "x" }, local, 0.5);
    expect(out.price).toBe(200n * 100_000_000n);
    expect(out.amounts).toEqual([100n * 100_000_000n, 200n * 100_000_000n]);
    expect("bogus" in out).toBe(false);
    expect(out.title).toBe("x");
  });
  test("refuses malformed local pricing", () => {
    expect(localPricingFromJson({ currency: "xyz", fields: { price: "1" } })).toBeNull();
    expect(localPricingFromJson({ currency: "php", fields: { price: "-1" } })).toBeNull();
    expect(localPricingFromJson({ currency: "php", fields: {} })).toBeNull();
    expect(localPricingFromJson(null)).toBeNull();
  });
  test("applies one amount per element of a list of objects, and only when the lengths match", () => {
    const local = localPricingFromJson({ currency: "php", fields: { "delivery[].fee": ["0", "5000"] } })!;
    const out = applyLocalPricing({ delivery: [{ id: "pickup", fee: 0n }, { id: "courier", fee: 9n }] }, local, 0.5);
    expect(out.delivery).toEqual([{ id: "pickup", fee: 0n }, { id: "courier", fee: 100n * 100_000_000n }]);
    const short = applyLocalPricing({ delivery: [{ id: "pickup", fee: 7n }] }, local, 0.5);
    expect(short.delivery).toEqual([{ id: "pickup", fee: 7n }]);
  });
});
