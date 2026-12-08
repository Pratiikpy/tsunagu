/** The longest path a sign-in or sign-up may send someone back to. */
const RETURN_TO_MAX = 200;

/**
 * Where to send someone after signing in or up, from a `next` value they arrived with (an invite
 * link they opened signed out, for example). Only a path on this site is accepted: it starts with one
 * "/", never "//" or "/\" (which browsers read as another site), and holds only URL-safe path and
 * query characters. Anything else is null, and the caller goes to its usual place.
 */
export function safeReturnTo(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > RETURN_TO_MAX) return null;
  if (!/^\/[A-Za-z0-9_\-./?=&%]*$/.test(raw)) return null;
  if (raw.startsWith("//")) return null;
  return raw;
}
