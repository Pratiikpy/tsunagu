import { eq } from "drizzle-orm";
import { passkeys } from "@tsunagu/db";
import { db, requireUser } from "@/lib/server";

/**
 * The signed-in person's own passkeys (ids and transports only), so the browser can ask for one of
 * them by name when it opens the pocket's backup key. Browsers that can't pick a passkey on their
 * own (Firefox on some systems: "Resident credentials or empty allowCredentials lists are not
 * supported") then still find it, and a phone nearby can offer it.
 */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  const rows = await db.select({ id: passkeys.credentialId, transports: passkeys.transports }).from(passkeys).where(eq(passkeys.userId, user.id));
  return Response.json({ passkeys: rows }, { headers: { "cache-control": "no-store" } });
}
