import { describe, expect, test } from "vitest";
import { clientAddressFrom } from "../src/client-address.js";

describe("client address for rate limits", () => {
  test("without a trusted proxy, everyone is one client (headers can be forged)", () => {
    expect(clientAddressFrom("1.2.3.4", null, undefined)).toBe("direct");
    expect(clientAddressFrom("1.2.3.4", null, "yes")).toBe("direct");
  });
  test("behind the proxy, the last forwarded address counts, so a forged first one doesn't", () => {
    expect(clientAddressFrom("6.6.6.6, 203.0.113.9", null, "1")).toBe("203.0.113.9");
    expect(clientAddressFrom("203.0.113.9", null, "true")).toBe("203.0.113.9");
    expect(clientAddressFrom(null, "198.51.100.2", "true")).toBe("198.51.100.2");
    expect(clientAddressFrom(" , ", null, "1")).toBe("direct");
  });
});
