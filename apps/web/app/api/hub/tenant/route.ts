import { HubError } from "@tsunagu/gateway";
import { pocketRole, touchPocket } from "@/lib/payments";
import { gateway, jsonError, log, requireUser } from "@/lib/server";

/** Allowlisted tenant RPC with the pocket's own tenant token (never the operator's). */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const body = (await request.json().catch(() => null)) as { method?: unknown; params?: unknown } | null;
  if (!body || typeof body.method !== "string" || !Array.isArray(body.params)) return jsonError(400, "Malformed hub request");
  try {
    await touchPocket(user.id, pocketRole(request));
    return Response.json({ result: await gateway.tenant(body.method, body.params, token) });
  } catch (e) {
    if (e instanceof HubError) {
      if (e.code !== "not_allowed") log.error("tenant_call_failed", { method: body.method, code: String(e.code), error: e.message });
      return jsonError(e.code === "not_allowed" ? 403 : 502, e.message);
    }
    throw e;
  }
}
