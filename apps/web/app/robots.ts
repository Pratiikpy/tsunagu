import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/preview";

/**
 * What search engines may read (ADR-197): the public site and creators' pages. Everything behind a
 * sign-in, every API, private-by-link pages (bills, receipts, tabs) and embeds stay out.
 */
/** Read per request, so the sitemap address is the origin this server answers on. */
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/home", "/money", "/pocket", "/start", "/signin", "/settle", "/bill/", "/r/", "/asks/", "/shop-orders/", "/clubs", "/purchases", "/activity",
        "/embed/", "/overlay/", "/helper", "/look", "/dev/"],
    }],
    sitemap: `${siteOrigin()}/sitemap.xml`,
  };
}
