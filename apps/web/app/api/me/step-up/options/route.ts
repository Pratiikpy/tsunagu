import { beginStepUp } from "@tsunagu/auth";
import { db, requireUser, rp } from "@/lib/server";

/** Start a passkey check of the signed-in person (audit 06, M1 and M2): only their own passkeys, with user verification. */
export async function POST() {
  const { user, error } = await requireUser();
  if (!user) return error;
  return Response.json(await beginStepUp(db, rp, user.id), { headers: { "cache-control": "no-store" } });
}
