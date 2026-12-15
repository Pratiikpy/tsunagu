import "server-only";
import { sql } from "drizzle-orm";
import { dayKeyIn } from "@tsunagu/core";
import { pageVisits } from "@tsunagu/db";
import { db, log } from "./server";
import { savedZoneOf } from "./time-zone";

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|headless/i;

/** The referring site, as a host name; "direct" when there is none or it is this site. */
export function visitSource(referer: string | null, ownHost: string | null): string {
  if (!referer) return "direct";
  try {
    const host = new URL(referer).hostname.replace(/^www\./, "").toLowerCase();
    if (!host || host === ownHost) return "direct";
    return host.slice(0, 100);
  } catch {
    return "direct";
  }
}

/**
 * Count one visit to a creator's public page: only a real page load (not a link prefetch), not a
 * bot, not the creator. Stores the day and the referring host, nothing about the visitor.
 */
export async function countVisit(creatorId: string, viewerId: string | null, h: Headers): Promise<void> {
  if (viewerId === creatorId) return;
  if (h.get("sec-fetch-dest") !== "document" || h.get("next-router-prefetch") || h.get("purpose") === "prefetch") return;
  if (BOT.test(h.get("user-agent") ?? "")) return;
  // The site's own name (RP_ID) first: behind a proxy the Host header can be the local address.
  const source = visitSource(h.get("referer"), process.env.RP_ID?.trim() || ((h.get("host") ?? "").split(":")[0] ?? null));
  // Her day, in the zone she saved, as Stats cuts "this month" (QA area F, finding 4).
  const day = dayKeyIn(new Date(), await savedZoneOf(creatorId).catch(() => "UTC"));
  await db.insert(pageVisits).values({ userId: creatorId, day, source, visits: 1 })
    .onConflictDoUpdate({ target: [pageVisits.userId, pageVisits.day, pageVisits.source], set: { visits: sql`${pageVisits.visits} + 1`, updatedAt: new Date() } })
    .catch((e) => log.error("visit_count_failed", { error: String(e) }));
}

/** A readable name for a referring host, for the stats screen. */
export function sourceName(host: string): string {
  const known: Record<string, string> = {
    "t.co": "X", "x.com": "X", "twitter.com": "X", "discord.com": "Discord", "discordapp.com": "Discord",
    "instagram.com": "Instagram", "l.instagram.com": "Instagram", "facebook.com": "Facebook", "l.facebook.com": "Facebook",
    "youtube.com": "YouTube", "tiktok.com": "TikTok", "t.me": "Telegram", "web.telegram.org": "Telegram", "reddit.com": "Reddit", "google.com": "Google",
  };
  return host === "direct" ? "Direct or a saved link" : known[host] ?? host;
}
