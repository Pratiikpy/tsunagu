import { cookies } from "next/headers";
import { AuthError, finishStepUp } from "@tsunagu/auth";
import { db, jsonError, requireUser, rp, SESSION_COOKIE } from "@/lib/server";

/**
 * Finish a passkey check of the signed-in person and return a step-up grant. The pocket screen keeps
 * it in memory only and sends it when it attaches a pocket or saves its recovery kit (audit 06, M1
 * and M2). The passkey's PRF output never comes here: the browser keeps it.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { response?: unknown } | null;
  if (!body || !isAssertion(body.response)) return jsonError(400, "Missing passkey response");
  try {
    const grant = await finishStepUp(db, rp, (await cookies()).get(SESSION_COOKIE)?.value, body.response as never);
    return Response.json({ grant: grant.token, expiresAt: grant.expiresAt.toISOString() }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof AuthError) return jsonError(401, e.message);
    throw e;
  }
}

/** An assertion has the shape every browser sends; anything else is refused before it is read. */
function isAssertion(v: unknown): boolean {
  const c = v as { id?: unknown; rawId?: unknown; type?: unknown; response?: { clientDataJSON?: unknown; authenticatorData?: unknown; signature?: unknown } } | null;
  return !!c && typeof c === "object" && typeof c.id === "string" && typeof c.rawId === "string" && c.type === "public-key"
    && !!c.response && typeof c.response === "object" && typeof c.response.clientDataJSON === "string"
    && typeof c.response.authenticatorData === "string" && typeof c.response.signature === "string";
}
