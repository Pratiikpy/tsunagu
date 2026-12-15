import { describe, expect, test } from "vitest";
import { isCrossSiteMutation } from "@tsunagu/core";
import { selfOriginFor } from "../lib/site-origin";

const local = "http://localhost:3100";
const site = "https://tsunagu.example";
const crossSite = (origin: string | null, siteOrigin?: string) =>
  isCrossSiteMutation({ method: "POST", origin, secFetchSite: origin === null ? null : "same-origin", selfOrigin: selfOriginFor(local, origin, siteOrigin) });

describe("same-site requests behind a proxy", () => {
  test("a visitor on the public site is not refused while the server sees its local address", () => {
    expect(crossSite(site, site)).toBe(false);
    expect(crossSite(site, `${site}/`)).toBe(false);
  });
  test("another site is still refused", () => {
    expect(crossSite("https://evil.example", site)).toBe(true);
  });
  test("without a site origin, the request's own origin is the only one accepted", () => {
    expect(crossSite(local, undefined)).toBe(false);
    expect(crossSite(site, undefined)).toBe(true);
  });
  test("a request with no Origin header falls back to Sec-Fetch-Site as before", () => {
    expect(crossSite(null, site)).toBe(false);
  });
});
