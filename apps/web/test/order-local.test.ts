import { describe, expect, it } from "vitest";
import { orderCreatorPrice, orderLocalPrice, readOrderLocal } from "../lib/order-local";

describe("an order's own-money price (ADR-223)", () => {
  it("accepts exactly the fields its kind has", () => {
    expect(readOrderLocal(undefined, "order")).toBeNull();
    expect(readOrderLocal({ currency: "jpy", fields: { unitPrice: "500" } }, "order")).toEqual({ currency: "jpy", fields: { unitPrice: "500" } });
    expect(readOrderLocal({ currency: "jpy", fields: { targetAmount: "50000", minShare: "500" } }, "goal")).not.toBe("invalid");
    expect(readOrderLocal({ currency: "jpy", fields: { unitPrice: "500" } }, "goal")).toBe("invalid");
    expect(readOrderLocal({ currency: "jpy", fields: { targetAmount: "50000" } }, "goal")).toBe("invalid");
    expect(readOrderLocal({ currency: "jpy", fields: { unitPrice: "500", extra: "1" } }, "order")).toBe("invalid");
    expect(readOrderLocal({ currency: "xyz", fields: { unitPrice: "500" } }, "order")).toBe("invalid");
    expect(readOrderLocal({ currency: "jpy", fields: { unitPrice: ["500"] } }, "order")).toBe("invalid");
  });

  it("reads back what was stored, only with the moment it was fixed", () => {
    const stored = { description: "", local: { currency: "php", fields: { unitPrice: "35000" } }, localSetAt: "2026-12-11T00:00:00.000Z" };
    const own = orderLocalPrice(stored);
    expect(own).toEqual({ currency: "php", fields: { unitPrice: "35000" }, setAt: "2026-12-11T00:00:00.000Z" });
    expect(orderCreatorPrice(own, "unitPrice")).toEqual({ currency: "php", minor: "35000" });
    expect(orderCreatorPrice(own, "targetAmount")).toBeNull();
    expect(orderLocalPrice({ local: stored.local })).toBeNull();
    expect(orderLocalPrice({ description: "" })).toBeNull();
  });
});
