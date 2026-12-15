import "server-only";
import { CROSS_SITE_REFUSAL, isCrossSiteMutation } from "@tsunagu/core";
import { selfOriginFor } from "./site-origin";
import { jsonError } from "./server";

/**
 * The origin check for the encrypted-file uploads, which skip proxy.ts so their bodies are streamed
 * instead of copied (proxy.ts, `config.matcher`). The same rule the proxy applies to every other
 * API route: a browser request naming another site is refused before the body is read.
 */
export function crossSiteRefusal(request: Request): Response | null {
  const crossSite = isCrossSiteMutation({
    method: request.method, origin: request.headers.get("origin"), secFetchSite: request.headers.get("sec-fetch-site"),
    selfOrigin: selfOriginFor(new URL(request.url).origin, request.headers.get("origin")),
  });
  return crossSite ? jsonError(403, CROSS_SITE_REFUSAL) : null;
}
