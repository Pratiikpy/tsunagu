import "server-only";
import { stepUpIssuedAt } from "@tsunagu/auth";
import { db } from "./server";

/** The header a pocket screen sends its step-up grant in (lib/pocket-client.ts). */
export const STEP_UP_HEADER = "x-step-up";

/**
 * Whether this request carries a passkey check of the signed-in person made within `maxAgeMs`
 * (audit 06, M1 and M2). The grant is held only by the page that made the check, never in a cookie,
 * so a stolen session alone has none.
 */
export async function hasStepUp(request: Request, userId: string, maxAgeMs: number): Promise<boolean> {
  const issued = await stepUpIssuedAt(db, userId, request.headers.get(STEP_UP_HEADER));
  return issued !== null && Date.now() - issued.getTime() <= maxAgeMs;
}

/** What a request without a fresh passkey check is told. */
export const STEP_UP_NEEDED = "Confirm with your passkey first, then try again.";
