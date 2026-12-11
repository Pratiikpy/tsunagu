import { endSession } from "@tsunagu/auth";
import { clearSession, db, sessionToken } from "@/lib/server";

export async function POST() {
  await endSession(db, await sessionToken());
  await clearSession();
  return Response.json({ ok: true });
}
