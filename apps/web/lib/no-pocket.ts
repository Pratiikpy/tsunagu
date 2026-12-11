import { PersonError } from "./person-error";

/** The one sentence for "this device has no open pocket", so every sheet can offer the way to one (F-3). */
export const NO_POCKET = "Your pocket isn't open on this device yet. Setting it up takes about a minute, then you come straight back here with everything you typed.";

/** Thrown by a pay sheet when there is no open pocket to pay from; sheets show a set-up link for it. */
export class NoPocketError extends PersonError {
  constructor() {
    super(NO_POCKET);
  }
}

/** Is this error text the no-pocket sentence (after friendlyError)? */
export function isNoPocket(message: string | null | undefined): boolean {
  return message === NO_POCKET;
}

/** Where a fan sets up a pocket and comes back from: the guide, returning to `back` (ADR-171). */
export function setUpPocketHref(back: string): string {
  return `/start/pocket?next=${encodeURIComponent(back)}`;
}
