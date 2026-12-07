import { AuthError, finishLogin } from "@tsunagu/auth";
import { db, jsonError, rp, setSession } from "@/lib/server";
import { rememberTimeZone } from "@/lib/time-zone";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { response?: unknown; timeZone?: unknown } | null;
  if (!body || typeof body.response !== "object") return jsonError(400, "Missing passkey response");
  try {
    const s = await finishLogin(db, rp, body.response as never);
    await setSession(s.token, s.expiresAt);
    // A person who never saved a time zone gets this browser's; one already saved is kept.
    await rememberTimeZone(s.userId, body.timeZone, "if-missing");
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof AuthError) return jsonError(401, e.message);
    throw e;
  }
}
