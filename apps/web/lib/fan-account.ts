/**
 * Fan accounts (ADR-170): someone who arrives to pay a creator signs up with a name and a passkey
 * only. They have no handle, so no public page; becoming a creator later claims one.
 */
export const FAN_NAME_MAX = 40;

/** A name a fan shows creators: 1 to 40 characters once trimmed, and no control characters. */
export function validFanName(name: string): boolean {
  const t = name.trim();
  // eslint-disable-next-line no-control-regex
  return t.length >= 1 && t.length <= FAN_NAME_MAX && !/[\u0000-\u001f\u007f]/.test(t);
}

/** A fan is a signed-in person without a handle: no page of their own. */
export function isFan(user: { handle: string | null }): boolean {
  return !user.handle;
}
