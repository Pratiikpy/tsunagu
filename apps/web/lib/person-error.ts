import { explainOutsideError } from "@tsunagu/core";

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

/** The message to show a person for an error, never raw text from outside Tsunagu. */
export function friendlyError(e: unknown, fallback = "Something went wrong. Nothing was taken; please try again."): string {
  if (e instanceof PersonError) return e.message;
  const name = e instanceof Error || (typeof DOMException !== "undefined" && e instanceof DOMException) ? (e as Error).name : "";
  const message = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  // eslint-disable-next-line no-console -- keep the detail for support; the person sees a sentence we wrote
  console.warn("shown as a plain sentence:", name || "error", message);
  return explainOutsideError(name, message) ?? fallback;
}
