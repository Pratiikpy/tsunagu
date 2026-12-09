import { explainOutsideError, pocketFundingRefusal, MIN_POCKET_FUNDING_SHANNONS } from "@tsunagu/core";

/**
 * What a person sees when something goes wrong. It is an allow-list: only sentences Tsunagu wrote
 * for people are shown as they are. Those are thrown as `PersonError`, by the app's own code and by
 * its API helpers for the API's own refusals. Anything else (the browser, the passkey, the pocket's
 * WASM, the hub) is never shown raw: a known failure becomes a plain explanation with what to do
 * next (`explainOutsideError` in @tsunagu/core), an unknown one becomes the caller's fallback, and
 * the detail goes to the console for support.
 */

/** A sentence written for the person, safe to show exactly as it is. */
export class PersonError extends Error {
  override name = "PersonError";
}

/**
 * Sentences for people that the pocket package (@tsunagu/pocket) throws as plain errors, and the
 * client's own status lines that may reach an error box. Exact matches only: they pass unchanged.
 */
const POCKET_SENTENCES: ReadonlySet<string> = new Set([
  // OPENING_STALLED_MESSAGE in @tsunagu/pocket host.ts.
  "The CKB network isn't answering right now, so your pocket couldn't be set up. Nothing was taken. Please try again in a few minutes.",
  "The CKB network didn't answer while setting up your pocket. Nothing was taken; please try again in a minute.",
  "The CKB network is slow right now. Still working on it; nothing has been taken.",
  // The pocket's own refusal of an opening below the hub's minimum (Pocket.openChannel).
  pocketFundingRefusal(MIN_POCKET_FUNDING_SHANNONS - 1n) as string,
  // Pocket.takeOut: the close was asked for but the chain hasn't confirmed it yet (blocks stalled).
  "The hub has not finished closing yet. Your money is safe; check again in a few minutes.",
  "This pocket is not open, so there is nothing to take out",
]);

/** The message to show a person for an error, never raw text from outside Tsunagu. */
export function friendlyError(e: unknown, fallback = "Something went wrong. Nothing was taken; please try again."): string {
  if (e instanceof PersonError) return e.message;
  if (e instanceof Error && POCKET_SENTENCES.has(e.message)) return e.message;
  const name = e instanceof Error || (typeof DOMException !== "undefined" && e instanceof DOMException) ? (e as Error).name : "";
  const message = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  // eslint-disable-next-line no-console -- keep the detail for support; the person sees a sentence we wrote
  console.warn("shown as a plain sentence:", name || "error", message);
  return explainOutsideError(name, message) ?? fallback;
}
