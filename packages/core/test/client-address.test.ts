import { describe, expect, test } from "vitest";
import { clientAddressFrom, proxySettingWarning } from "../src/client-address.js";

describe("client address for rate limits", () => {
  test("without a trusted proxy, everyone is one client (headers can be forged)", () => {
    expect(clientAddressFrom("1.2.3.4", undefined)).toBe("direct");
    expect(clientAddressFrom("1.2.3.4", "yes")).toBe("direct");
  });
  test("behind the proxy, the last forwarded address counts, so a forged first one doesn't", () => {
    expect(clientAddressFrom("6.6.6.6, 203.0.113.9", "1")).toBe("203.0.113.9");
    expect(clientAddressFrom("203.0.113.9", "true")).toBe("203.0.113.9");
    // Only the header our proxy sets is read: an X-Real-IP the visitor chose is ignored (audit 06, L11).
    expect(clientAddressFrom(null, "true")).toBe("direct");
    expect(clientAddressFrom(" , ", "1")).toBe("direct");
  });
});

describe("the trusted-proxy setting at startup (QA area E, finding 8)", () => {
  test("a public deployment without it is warned: every app and visitor would share one rate limit", () => {
    expect(proxySettingWarning({ RP_ORIGIN: "https://tsunagu.example" })).toMatch(/TRUST_PROXY_HEADERS/);
    expect(proxySettingWarning({ RP_ORIGIN: "https://tsunagu.example", TRUST_PROXY_HEADERS: "false" })).toMatch(/TRUST_PROXY_HEADERS/);
  });
  test("set, or a local server with no proxy, is quiet", () => {
    expect(proxySettingWarning({ RP_ORIGIN: "https://tsunagu.example", TRUST_PROXY_HEADERS: "true" })).toBeNull();
    expect(proxySettingWarning({ RP_ORIGIN: "https://tsunagu.example", TRUST_PROXY_HEADERS: "1" })).toBeNull();
    expect(proxySettingWarning({ RP_ORIGIN: "http://localhost:3715" })).toBeNull();
  });
});
