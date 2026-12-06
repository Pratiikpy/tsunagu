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
