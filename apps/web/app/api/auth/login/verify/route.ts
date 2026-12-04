import { AuthError, finishLogin } from "@tsunagu/auth";
import { db, jsonError, rp, setSession } from "@/lib/server";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { response?: unknown } | null;
  if (!body || typeof body.response !== "object") return jsonError(400, "Missing passkey response");
  try {
    const s = await finishLogin(db, rp, body.response as never);
    await setSession(s.token, s.expiresAt);
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof AuthError) return jsonError(401, e.message);
    throw e;
  }
}
