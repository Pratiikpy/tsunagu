import { AuthError, finishRegistration } from "@tsunagu/auth";
import { db, jsonError, rp, setSession } from "@/lib/server";
import { rememberTimeZone } from "@/lib/time-zone";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { response?: unknown; handle?: unknown; displayName?: unknown; timeZone?: unknown } | null;
  if (!body || typeof body.response !== "object" || typeof body.handle !== "string") return jsonError(400, "Missing passkey response or name");
  try {
    const handle = body.handle.trim().toLowerCase();
    const displayName = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 60) : handle;
    const s = await finishRegistration(db, rp, body.response as never, { displayName, handle });
    await setSession(s.token, s.expiresAt);
    // Quiet hours hold pushes until morning where this person is, from the first day.
    await rememberTimeZone(s.userId, body.timeZone, "set");
    return Response.json({ ok: true, handle });
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.code === "handle" ? 409 : 400, e.message);
    throw e;
  }
}
