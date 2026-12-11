import { describe, expect, it } from "vitest";
import {
  applyLocalPricing, defaultShopConfig, discountedTotal, discountOff, discountRefusal, localToShannons, localToShannonsDown, normalizeDiscountCode,
  shopConfigFromJson, shopConfigToJson, shopFromPrice, shopLine, shopPricesVary, shopTotal, validateDiscountCode, validateShopConfig,
  type DiscountCode, type ShopConfig,
} from "../src/index.js";

const CKB = 100_000_000n;
const withChoices = (): ShopConfig => ({
  ...defaultShopConfig(),
  stock: null,
  delivery: [{ id: "meetup", kind: "meetup", label: "Meet-up", fee: 0n }, { id: "courier", kind: "courier", label: "Courier", fee: 3n * CKB }],
  variants: [
    { id: "s", label: "S", price: 10n * CKB, stock: 2 },
    { id: "m", label: "M", price: 10n * CKB, stock: null },
    { id: "xl", label: "XL", price: 12n * CKB, stock: 0 },
  ],
});

describe("shop item choices", () => {
  it("prices an order from the chosen choice, plus delivery", () => {
    const c = withChoices();
    expect(shopTotal(c, 2, "courier", "xl")).toBe(24n * CKB + 3n * CKB);
    expect(shopLine(c, 3, "meetup", "s")).toEqual({ unitPrice: 10n * CKB, items: 30n * CKB, deliveryFee: 0n, variant: c.variants[0] });
  });

  it("refuses an order with no choice, an unknown choice, or a choice on an item without any", () => {
    const c = withChoices();
    expect(shopTotal(c, 1, "meetup")).toBeNull();
    expect(shopTotal(c, 1, "meetup", "xxl")).toBeNull();
    expect(shopTotal(defaultShopConfig(), 1, "meetup", "s")).toBeNull();
    expect(shopTotal(defaultShopConfig(), 1, "meetup")).toBe(10n * CKB);
  });

  it("says 'from' the cheapest choice only when prices differ", () => {
    expect(shopFromPrice(withChoices())).toBe(10n * CKB);
    expect(shopPricesVary(withChoices())).toBe(true);
    expect(shopPricesVary({ ...withChoices(), variants: withChoices().variants.slice(0, 2) })).toBe(false);
    expect(shopFromPrice(defaultShopConfig())).toBe(10n * CKB);
  });

  it("validates choices: two or more, distinct names, prices and stock in range", () => {
    expect(validateShopConfig(withChoices()).ok).toBe(true);
    expect(validateShopConfig({ ...withChoices(), variants: withChoices().variants.slice(0, 1) }).ok).toBe(false);
    expect(validateShopConfig({ ...withChoices(), variants: [...withChoices().variants.slice(0, 2), { id: "m2", label: " m ", price: CKB, stock: 1 }] }).ok).toBe(false);
    expect(validateShopConfig({ ...withChoices(), variants: [...withChoices().variants.slice(0, 2), { id: "z", label: "Z", price: 0n, stock: 1 }] }).ok).toBe(false);
    expect(validateShopConfig({ ...withChoices(), variants: [...withChoices().variants.slice(0, 2), { id: "z", label: "Z", price: CKB, stock: -1 }] }).ok).toBe(false);
    expect(validateShopConfig({ ...withChoices(), variants: [...withChoices().variants.slice(0, 2), { id: "BAD ID", label: "Z", price: CKB, stock: 1 }] }).ok).toBe(false);
    expect(validateShopConfig({ ...withChoices(), stock: 5 }).ok).toBe(false);
    const many = Array.from({ length: 13 }, (_, i) => ({ id: `v${i}`, label: `V${i}`, price: CKB, stock: null }));
    expect(validateShopConfig({ ...withChoices(), variants: many }).ok).toBe(false);
  });

  it("round-trips through JSON, and reads items saved before choices existed", () => {
    const c = withChoices();
    expect(shopConfigFromJson(JSON.parse(JSON.stringify(shopConfigToJson(c))))).toEqual(c);
    const old = shopConfigToJson(defaultShopConfig()) as Record<string, unknown>;
    delete old.variants;
    expect(shopConfigFromJson(old)?.variants).toEqual([]);
    expect(shopConfigFromJson({ ...old, variants: [{ id: "a", label: "A", price: "x", stock: null }] })).toBeNull();
  });

  it("prices each choice in the creator's own currency at the rate", () => {
    const c = withChoices();
    const priced = applyLocalPricing(c, { currency: "jpy", fields: { price: "1000", "variants[].price": ["1000", "1000", "1200"] } }, 2);
    expect(priced.variants.map((v) => v.price)).toEqual([localToShannons(1000n, "jpy", 2), localToShannons(1000n, "jpy", 2), localToShannons(1200n, "jpy", 2)]);
    expect(priced.variants[0]!.stock).toBe(2);
  });
});

const code = (over: Partial<DiscountCode> = {}): DiscountCode => ({ code: "SPRING10", kind: "percent", percent: 10, amount: null, currency: "ckb", maxUses: null, expiresAt: null, active: true, blockId: null, ...over });
const now = new Date("2026-12-11T00:00:00Z");

describe("discount codes", () => {
  it("normalizes what a buyer types", () => {
    expect(normalizeDiscountCode("  spring10 ")).toBe("SPRING10");
  });

  it("validates a code being made", () => {
    expect(validateDiscountCode(code(), now).ok).toBe(true);
    expect(validateDiscountCode(code({ code: "AB" }), now).ok).toBe(false);
    expect(validateDiscountCode(code({ code: "SPRING 10" }), now).ok).toBe(false);
    expect(validateDiscountCode(code({ percent: 0 }), now).ok).toBe(false);
    expect(validateDiscountCode(code({ percent: 91 }), now).ok).toBe(false);
    expect(validateDiscountCode(code({ percent: 12.5 }), now).ok).toBe(false);
    expect(validateDiscountCode(code({ kind: "fixed", percent: null, amount: 5n * CKB }), now).ok).toBe(true);
    expect(validateDiscountCode(code({ kind: "fixed", percent: null, amount: 0n }), now).ok).toBe(false);
    expect(validateDiscountCode(code({ kind: "fixed", percent: null, amount: 500n, currency: "jpy" }), now).ok).toBe(true);
    expect(validateDiscountCode(code({ maxUses: 0 }), now).ok).toBe(false);
    expect(validateDiscountCode(code({ expiresAt: new Date(now.getTime() - 1) }), now).ok).toBe(false);
  });

  it("refuses a code that is off, for another item, ended, used up, or in another currency", () => {
    const at = { now, uses: 0, blockId: "b1", pricedIn: "ckb" };
    expect(discountRefusal(code(), at)).toBeNull();
    expect(discountRefusal(code({ active: false }), at)).toMatch(/isn't active/);
    expect(discountRefusal(code({ blockId: "b2" }), at)).toMatch(/different item/);
    expect(discountRefusal(code({ blockId: "b1" }), at)).toBeNull();
    expect(discountRefusal(code({ expiresAt: now }), at)).toMatch(/ended/);
    expect(discountRefusal(code({ maxUses: 3 }), { ...at, uses: 3 })).toMatch(/used up/);
    expect(discountRefusal(code({ maxUses: 3 }), { ...at, uses: 2 })).toBeNull();
    expect(discountRefusal(code({ kind: "fixed", percent: null, amount: 500n, currency: "jpy" }), at)).toMatch(/JPY/);
    // A percentage works whatever the item is priced in.
    expect(discountRefusal(code(), { ...at, pricedIn: "jpy" })).toBeNull();
  });

  it("takes a percentage off the items rounded down, never more than the items", () => {
    expect(discountOff(code({ percent: 10 }), 333n, null)).toBe(33n);
    expect(discountOff(code({ kind: "fixed", percent: null }), 20n * CKB, 5n * CKB)).toBe(5n * CKB);
    expect(discountOff(code({ kind: "fixed", percent: null }), 4n * CKB, 5n * CKB)).toBe(4n * CKB);
  });

  it("keeps the delivery fee and refuses a total below the smallest payment", () => {
    expect(discountedTotal(20n * CKB, 3n * CKB, 2n * CKB)).toEqual({ total: 21n * CKB });
    expect(discountedTotal(2n * CKB, 0n, 2n * CKB)).toHaveProperty("refusal");
    expect(discountedTotal(2n * CKB, 3n * CKB, 2n * CKB)).toEqual({ total: 3n * CKB });
  });

  it("converts a fixed local amount rounding down, never promising more off", () => {
    expect(localToShannonsDown(500n, "jpy", 3)).toBeLessThanOrEqual(localToShannons(500n, "jpy", 3));
    expect(localToShannons(500n, "jpy", 3) - localToShannonsDown(500n, "jpy", 3)).toBeLessThanOrEqual(1n);
  });
});
