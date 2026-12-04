import { HubError } from "@tsunagu/gateway";
import { gateway, jsonError, requireUser } from "@/lib/server";

/** The pocket's independent chain reads (read-only outside the dev chain). */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { method?: unknown; params?: unknown } | null;
  if (!body || typeof body.method !== "string" || !Array.isArray(body.params)) return jsonError(400, "Malformed chain request");
  try {
    return Response.json({ result: await gateway.ckb(body.method, body.params) });
  } catch (e) {
    if (e instanceof HubError) return jsonError(e.code === "not_allowed" ? 403 : 502, e.message);
    throw e;
  }
}
