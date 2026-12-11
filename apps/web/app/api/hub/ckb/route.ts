import { HubError } from "@tsunagu/gateway";
import { gateway, jsonError, requireUser } from "@/lib/server";
import { chainReadsAllowed } from "@/lib/user-limit";

/** The pocket's independent chain reads (read-only outside the dev chain). */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { method?: unknown; params?: unknown } | null;
  if (!body || typeof body.method !== "string" || !Array.isArray(body.params)) return jsonError(400, "Malformed chain request");
  if (!chainReadsAllowed(user.id)) return jsonError(429, "Too many chain reads in a minute. Wait a moment, then try again.");
  try {
    return Response.json({ result: await gateway.ckb(body.method, body.params) });
  } catch (e) {
    if (e instanceof HubError) return jsonError(e.code === "not_allowed" ? 403 : 502, e.message);
    throw e;
  }
}
