import { AuthError, finishRegistration } from "@tsunagu/auth";
import { FAN_NAME_MAX, validFanName } from "@/lib/fan-account";
import { db, jsonError, rp, setSession } from "@/lib/server";
import { markIfSuiteAccount } from "@/lib/test-accounts";
import { rememberTimeZone } from "@/lib/time-zone";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { response?: unknown; handle?: unknown; displayName?: unknown; timeZone?: unknown; fan?: unknown } | null;
  const fan = body?.fan === true;
  if (!body || !isCredential(body.response) || (!fan && typeof body.handle !== "string")) return jsonError(400, "Missing passkey response or name");
  // A fan (ADR-170): a name and a passkey, no handle and so no page.
  if (fan && (typeof body.displayName !== "string" || !validFanName(body.displayName))) return jsonError(400, `Your name needs 1 to ${FAN_NAME_MAX} characters`);
  try {
    const handle = fan ? null : (body.handle as string).trim().toLowerCase();
    const displayName = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 60) : (handle ?? "");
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
