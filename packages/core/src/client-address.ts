/**
 * The visitor's address for rate limits. Forwarded headers count only behind our own proxy
 * (`trust` is "1" or "true"); then the last X-Forwarded-For entry is the one that proxy added,
 * since earlier entries are whatever the visitor claimed. Only that header is read: X-Real-IP is
 * not overwritten by every proxy, so a visitor could choose it (audit 06, L11). Without trust,
 * everyone is one client, which is why a public deployment refuses to start without it.
 */
export function clientAddressFrom(forwardedFor: string | null, trust: string | undefined): string {
  if (trust !== "1" && trust !== "true") return "direct";
  const hops = (forwardedFor ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  return hops.at(-1) || "direct";
}

/**
 * Why the server must not start, or null. On a public deployment (an https origin) the app sits
 * behind a proxy, so without TRUST_PROXY_HEADERS every visitor and every app is the one client
 * "direct": they share each rate limit, and anyone could lock everyone out of signing in by sending
 * 31 requests a minute (audit 06, M5; QA area E, finding 8). A local server with no proxy needs no
 * setting.
 */
export function proxySettingWarning(env: Readonly<Record<string, string | undefined>>): string | null {
  if (!env.RP_ORIGIN?.startsWith("https://")) return null;
  if (env.TRUST_PROXY_HEADERS === "1" || env.TRUST_PROXY_HEADERS === "true") return null;
  return "TRUST_PROXY_HEADERS is not set to true: every visitor and app would count as one client and share every rate limit, so one stranger could lock everyone out of signing in. Run the app behind your own proxy and set it (deploy/README.md).";
}
