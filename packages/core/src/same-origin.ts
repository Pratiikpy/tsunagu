/**
 * Cross-site request forgery: a request that changes something must come from Tsunagu's own pages.
 * A browser always sends Origin on such a request, and Sec-Fetch-Site on every request it makes;
 * either one naming another site refuses it. A request with neither header comes from a program, not
 * a browser carrying someone's cookie, and is let through (an app calling the API).
 *
 * The proxy applies this to every API route it sees. The upload routes are kept out of the proxy so
 * their bodies are not buffered (Next.js copies a proxied body in memory and cuts it at
 * `proxyClientMaxBodySize`), and call this themselves (audit 06 follow-up, N1).
 */
export function isCrossSiteMutation(r: { method: string; origin: string | null; secFetchSite: string | null; selfOrigin: string }): boolean {
  const method = r.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  if (r.origin && r.origin !== r.selfOrigin) return true;
  return r.secFetchSite === "cross-site";
}

/** What a refused cross-site request is told. */
export const CROSS_SITE_REFUSAL = "Requests that change something must come from Tsunagu itself";
