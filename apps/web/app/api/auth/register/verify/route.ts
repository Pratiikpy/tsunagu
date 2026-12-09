import { AuthError, finishRegistration } from "@tsunagu/auth";
import { db, jsonError, rp, setSession } from "@/lib/server";
import { markIfSuiteAccount } from "@/lib/test-accounts";
import { rememberTimeZone } from "@/lib/time-zone";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { response?: unknown; handle?: unknown; displayName?: unknown; timeZone?: unknown } | null;
  if (!body || !isCredential(body.response) || typeof body.handle !== "string") return jsonError(400, "Missing passkey response or name");
  try {
    const handle = body.handle.trim().toLowerCase();
    const displayName = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 60) : handle;
    const s = await finishRegistration(db, rp, body.response as never, { displayName, handle });
    await setSession(s.token, s.expiresAt);
    // Quiet hours hold pushes until morning where this person is, from the first day.
    await rememberTimeZone(s.userId, body.timeZone, "set");
    // Accounts the suites make are left out of the operator's numbers (PLAN 10.3).
    await markIfSuiteAccount(s.userId, handle, request);
    return Response.json({ ok: true, handle });
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.code === "handle" ? 409 : 400, e.message);
    throw e;
  }
}

/** A passkey answer has the shape every browser sends; anything else is refused before it is read. */
function isCredential(v: unknown): boolean {
  const c = v as { id?: unknown; rawId?: unknown; response?: { clientDataJSON?: unknown } } | null;
  return !!c && typeof c === "object" && typeof c.id === "string" && typeof c.rawId === "string"
    && !!c.response && typeof c.response === "object" && typeof c.response.clientDataJSON === "string";
}
