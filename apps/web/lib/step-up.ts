import "server-only";
import { stepUpIssuedAt } from "@tsunagu/auth";
import { db, sessionToken } from "./server";

/** The header a pocket screen sends its step-up grant in (lib/pocket-client.ts). */
export const STEP_UP_HEADER = "x-step-up";

/**
 * Whether this request carries a passkey check of the signed-in person made within `maxAgeMs`
 * (audit 06, M1 and M2), in the very session this request comes with. The grant is held only by the
 * page that made the check, never in a cookie, so a stolen session alone has none, and a grant lifted
 * from one session is refused in another.
 */
export async function hasStepUp(request: Request, userId: string, maxAgeMs: number): Promise<boolean> {
  const issued = await stepUpIssuedAt(db, userId, request.headers.get(STEP_UP_HEADER), await sessionToken());
  return issued !== null && Date.now() - issued.getTime() <= maxAgeMs;
}

/** What a request without a fresh passkey check is told. */
export const STEP_UP_NEEDED = "Confirm with your passkey first, then try again.";
