import type { Metadata } from "next";

/**
 * Link previews (ADR-197): every public page says what it is when its link is pasted into a chat
 * or a post, with a picture made from its own data by /api/og. Only what the page itself shows
 * publicly goes into a preview.
 */

/** Where previews and canonical links point: the public origin this server answers on. */
export function siteOrigin(): string {
  const raw = process.env.RP_ORIGIN?.trim() || "http://localhost:3000";
  try { return new URL(raw).origin; } catch { return "http://localhost:3000"; }
}

export type OgKind = "site" | "creator" | "block" | "order" | "bill" | "receipt";

const SITE_CARD_VERSION = "2";

/** The preview picture's address for one page. Values are passed as query parameters and validated by the route. */
export function ogImagePath(kind: OgKind, params: Record<string, string | undefined> = {}): string {
  const q = new URLSearchParams({ k: kind });
  // A new look for the site card gets a new URL, so chat apps that cached the old picture fetch it again.
  if (kind === "site") q.set("v", SITE_CARD_VERSION);
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  return `/api/og?${q.toString()}`;
}

/** Shorten a description to what a preview shows, on a word boundary. */
export function clip(text: string, max = 180): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:]+$/, "")}…`;
}

/**
 * The metadata of one public page: its title, description, canonical address, Open Graph and
 * Twitter card, with the generated picture. `index: false` keeps private-by-link pages (bills,
 * receipts) out of search while still previewing in chats.
 */
export function previewMetadata(p: { title: string; description: string; path: string; image: string; index?: boolean; type?: "website" | "profile" | "article" }): Metadata {
  const description = clip(p.description);
  return {
    title: p.title,
    description,
    alternates: { canonical: p.path },
    openGraph: {
      title: p.title, description, url: p.path, siteName: "Tsunagu", type: p.type ?? "website", locale: "en",
      images: [{ url: p.image, width: 1200, height: 630, alt: p.title }],
    },
    twitter: { card: "summary_large_image", title: p.title, description, images: [p.image] },
    ...(p.index === false ? { robots: { index: false, follow: false } } : {}),
  };
}

/** JSON-LD for a page, safe inside a script tag: no "<" can close it early. */
export function jsonLd(data: Record<string, unknown>): string {
  return JSON.stringify({ "@context": "https://schema.org", ...data }).replace(/</g, "\\u003c");
}
