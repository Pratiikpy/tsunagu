/**
 * A plain link on the creator's page (ADR-222): a title, an outside address and an optional icon,
 * like a Linktree button. It takes no payment. Only http and https addresses are allowed, without a
 * user name or password in them, so a link can't run script or hide where it really goes.
 */
import type { Check } from "./rules.js";

export const LINK_ICONS = ["link", "globe", "video", "music", "chat", "book", "bag", "mail"] as const;
export type LinkIcon = (typeof LINK_ICONS)[number];

export interface LinkConfig {
  readonly url: string;
  readonly icon: LinkIcon | null;
}

export const LINK_URL_MAX = 2000;

export function defaultLinkConfig(): LinkConfig {
  return { url: "", icon: null };
}

/**
 * The address to store and link to, or why it can't be used. A bare host ("hana.shop/zines") is
 * read as https. Anything that isn't http or https (javascript:, data:, file:, mailto:) is refused.
 */
export function safeLinkUrl(typed: string): { url: string } | { refusal: string } {
  const t = typed.trim();
  if (t.length === 0) return { refusal: "Add the address it opens" };
  if (t.length > LINK_URL_MAX) return { refusal: `Keep the address under ${LINK_URL_MAX + 1} characters` };
  if (/[\s<>"]/.test(t)) return { refusal: "An address has no spaces or quotes" };
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(t);
  let u: URL;
  try { u = new URL(hasScheme ? t : `https://${t}`); } catch { return { refusal: "That address can't be read. Copy it from your browser's address bar." }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { refusal: "Only web addresses (https:// or http://) can be linked" };
  if (u.username || u.password) return { refusal: "Leave the user name and password out of the address" };
  if (!u.hostname.includes(".")) return { refusal: "That address has no site in it, like example.com" };
  return { url: u.toString() };
}

/** The site's name as people see it before tapping ("hana.shop"), so the page shows where a link goes. */
export function linkHost(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

export function validateLinkConfig(c: LinkConfig): Check {
  const safe = safeLinkUrl(c.url);
  if ("refusal" in safe) return { ok: false, field: "url", reason: safe.refusal };
  if (safe.url !== c.url) return { ok: false, field: "url", reason: "That address can't be read. Copy it from your browser's address bar." };
  if (c.icon !== null && !(LINK_ICONS as readonly string[]).includes(c.icon)) return { ok: false, field: "icon", reason: "Pick one of the icons, or none" };
  return { ok: true };
}

export function linkConfigToJson(c: LinkConfig): Record<string, unknown> {
  return { url: c.url, icon: c.icon };
}

export function linkConfigFromJson(raw: unknown): LinkConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.url !== "string") return null;
  const icon = r.icon === null || r.icon === undefined ? null : (LINK_ICONS as readonly unknown[]).includes(r.icon) ? (r.icon as LinkIcon) : undefined;
  if (icon === undefined) return null;
  return { url: r.url, icon };
}
