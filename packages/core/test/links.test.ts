import { describe, expect, it } from "vitest";
import { linkConfigFromJson, linkConfigToJson, linkHost, safeLinkUrl, validateLinkConfig } from "../src/index.js";

describe("plain link blocks", () => {
  it("keeps web addresses and reads a bare host as https", () => {
    expect(safeLinkUrl("https://hana.shop/zines?x=1")).toEqual({ url: "https://hana.shop/zines?x=1" });
    expect(safeLinkUrl("  hana.shop/zines ")).toEqual({ url: "https://hana.shop/zines" });
    expect(safeLinkUrl("http://example.org")).toEqual({ url: "http://example.org/" });
  });

  it("refuses anything that isn't http or https, or that hides where it goes", () => {
    for (const bad of ["javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,<b>x</b>", "file:///etc/passwd", "mailto:a@b.co", "ftp://x.org", "vbscript:x"]) {
      expect(safeLinkUrl(bad)).toHaveProperty("refusal");
    }
    expect(safeLinkUrl("https://user:pass@bank.example")).toHaveProperty("refusal");
    expect(safeLinkUrl("https://localhost/x")).toHaveProperty("refusal");
    expect(safeLinkUrl("")).toHaveProperty("refusal");
    expect(safeLinkUrl("https://a.b/ c")).toHaveProperty("refusal");
    expect(safeLinkUrl(`https://a.co/${"x".repeat(2001)}`)).toHaveProperty("refusal");
  });

  it("validates a saved config only in its normal form, with a known icon", () => {
    expect(validateLinkConfig({ url: "https://hana.shop/", icon: "bag" }).ok).toBe(true);
    expect(validateLinkConfig({ url: "hana.shop", icon: null }).ok).toBe(false);
    expect(validateLinkConfig({ url: "https://hana.shop/", icon: "rocket" as never }).ok).toBe(false);
  });

  it("round-trips and refuses malformed stored configs", () => {
    const c = { url: "https://hana.shop/", icon: "video" as const };
    expect(linkConfigFromJson(linkConfigToJson(c))).toEqual(c);
    expect(linkConfigFromJson({ url: "https://x.co/" })).toEqual({ url: "https://x.co/", icon: null });
    expect(linkConfigFromJson({ url: 5 })).toBeNull();
    expect(linkConfigFromJson({ url: "https://x.co/", icon: "rocket" })).toBeNull();
  });

  it("names the site a link goes to", () => {
    expect(linkHost("https://www.youtube.com/@hana")).toBe("youtube.com");
    expect(linkHost("not a url")).toBe("");
  });
});
