/**
 * The visitor's address for rate limits. Forwarded headers count only behind our own proxy
 * (`trust` is "1" or "true"); then the last X-Forwarded-For entry is the one that proxy added,
 * since earlier entries are whatever the visitor claimed. Without trust, everyone is one client.
 */
export function clientAddressFrom(forwardedFor: string | null, realIp: string | null, trust: string | undefined): string {
  if (trust !== "1" && trust !== "true") return "direct";
  const hops = (forwardedFor ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  return hops.at(-1) || realIp || "direct";
}

/**
 * A warning for the server's start, or null. On a public deployment (an https origin) the app sits
 * behind a proxy, so without TRUST_PROXY_HEADERS every visitor and every app is the one client
 * "direct": they share each rate limit and the apps API's per-client quote limit, and one busy app
 * locks the others out (QA area E, finding 8). A local server with no proxy needs no setting.
 */
export function proxySettingWarning(env: Readonly<Record<string, string | undefined>>): string | null {
  if (!env.RP_ORIGIN?.startsWith("https://")) return null;
  if (env.TRUST_PROXY_HEADERS === "1" || env.TRUST_PROXY_HEADERS === "true") return null;
  return "TRUST_PROXY_HEADERS is not set to true: every visitor and app counts as one client, so they share rate limits and the apps API's quote limit. Set it when the app runs behind your own proxy (deploy/README.md).";
}
