import type { MetadataRoute } from "next";
import { and, eq, isNotNull, isNull, max } from "drizzle-orm";
import { blocks, users } from "@tsunagu/db";
import { db, log } from "@/lib/server";
import { siteOrigin } from "@/lib/preview";
import { USES } from "./for/uses";

/** Read at request time: the list of public creators changes as people publish. */
export const dynamic = "force-dynamic";

const SITE_PAGES = ["/", "/how-it-works", "/for", "/fees", "/help", "/developers", "/lightning"] as const;

/**
 * Every public page worth finding (ADR-197): the site, each "for" page, and each creator with at
 * least one live block, dated by her latest change. Test accounts are left out.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin();
  const site: MetadataRoute.Sitemap = [
    ...SITE_PAGES.map((p) => ({ url: `${origin}${p === "/" ? "" : p}`, changeFrequency: "weekly" as const, priority: p === "/" ? 1 : 0.6 })),
    ...USES.map((u) => ({ url: `${origin}/for/${u.slug}`, changeFrequency: "monthly" as const, priority: 0.5 })),
  ];
  const creators = await db.select({ handle: users.handle, updated: max(blocks.updatedAt) }).from(users)
    .innerJoin(blocks, and(eq(blocks.userId, users.id), eq(blocks.status, "live")))
    .where(and(isNotNull(users.handle), isNull(users.testAccount)))
    .groupBy(users.handle).limit(10_000)
    .catch((e: unknown) => { log.error("sitemap_creators_failed", { error: String(e) }); return []; });
  return [
    ...site,
    ...creators.filter((c) => c.handle).map((c) => ({ url: `${origin}/${c.handle}`, lastModified: c.updated ?? undefined, changeFrequency: "daily" as const, priority: 0.8 })),
  ];
}
