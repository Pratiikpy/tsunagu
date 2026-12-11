import { describe, expect, test } from "vitest";
import { isCrossSiteMutation } from "../src/same-origin.js";

const self = "https://tsunagu.example";
const check = (method: string, origin: string | null, secFetchSite: string | null) => isCrossSiteMutation({ method, origin, secFetchSite, selfOrigin: self });

describe("cross-site request forgery check", () => {
  test("a write from another site is refused, by Origin or by Sec-Fetch-Site", () => {
    expect(check("POST", "https://evil.example", null)).toBe(true);
    expect(check("PUT", null, "cross-site")).toBe(true);
    expect(check("DELETE", "null", "same-origin")).toBe(true);
    expect(check("patch", "https://evil.example", "same-origin")).toBe(true);
  });
  test("a write from Tsunagu's own page, or from a program with neither header, goes through", () => {
    expect(check("POST", self, "same-origin")).toBe(false);
    expect(check("POST", null, null)).toBe(false);
    expect(check("POST", null, "same-site")).toBe(false);
  });
  test("reads are never refused here", () => {
    expect(check("GET", "https://evil.example", "cross-site")).toBe(false);
    expect(check("HEAD", "https://evil.example", "cross-site")).toBe(false);
  });
});
