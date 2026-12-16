import { afterEach, describe, expect, it } from "vitest";
import { icoFromPng } from "../lib/ico";
import { clip, jsonLd, ogImagePath, previewMetadata, siteOrigin } from "../lib/preview";

describe("link previews (ADR-197)", () => {
  const was = process.env.RP_ORIGIN;
  afterEach(() => { process.env.RP_ORIGIN = was; });

  it("use the origin the server answers on, and fall back safely", () => {
    process.env.RP_ORIGIN = "https://tsunagu.example/some/path";
    expect(siteOrigin()).toBe("https://tsunagu.example");
    process.env.RP_ORIGIN = "not a url";
    expect(siteOrigin()).toBe("http://localhost:3000");
  });

  it("carry each page's own picture address, with only the values given", () => {
    expect(ogImagePath("site")).toBe("/api/og?k=site&v=2");
    expect(ogImagePath("block", { h: "hana", b: "abc1234", o: undefined })).toBe("/api/og?k=block&h=hana&b=abc1234");
  });

  it("clip long descriptions on a word, never mid-word", () => {
    const long = "word ".repeat(60);
    const out = clip(long, 50);
    expect(out.length).toBeLessThanOrEqual(50);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/wor…$/);
    expect(clip("  short   text ")).toBe("short text");
  });

  it("give Open Graph, a large Twitter card, a canonical address, and keep private pages out of search", () => {
    const m = previewMetadata({ title: "A", description: "B", path: "/bill/x", image: "/api/og?k=bill", index: false });
    expect(m.alternates?.canonical).toBe("/bill/x");
    expect(m.openGraph).toMatchObject({ title: "A", url: "/bill/x", siteName: "Tsunagu" });
    expect(m.twitter).toMatchObject({ card: "summary_large_image" });
    expect(m.robots).toEqual({ index: false, follow: false });
    expect(previewMetadata({ title: "A", description: "B", path: "/", image: "/i" }).robots).toBeUndefined();
  });

  it("write structured data that can't close its script tag", () => {
    const out = jsonLd({ "@type": "Person", name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("<");
    expect(JSON.parse(out)).toMatchObject({ "@context": "https://schema.org", name: "</script><script>alert(1)</script>" });
  });
});

describe("favicon.ico", () => {
  it("wraps a PNG in a valid one-image ICO directory", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const ico = icoFromPng(png, 48);
    const v = new DataView(ico.buffer);
    expect(v.getUint16(0, true)).toBe(0);
    expect(v.getUint16(2, true)).toBe(1);
    expect(v.getUint16(4, true)).toBe(1);
    expect(ico[6]).toBe(48);
    expect(v.getUint32(14, true)).toBe(png.length);
    expect(v.getUint32(18, true)).toBe(22);
    expect([...ico.slice(22)]).toEqual([...png]);
    expect(icoFromPng(png, 256)[6]).toBe(0);
  });
});
