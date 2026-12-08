import { HubError } from "@tsunagu/gateway";
import { pocketRole, touchPocket } from "@/lib/payments";
import { gateway, jsonError, log, requireUser } from "@/lib/server";
import { acceptTokenOpening, refuseTokenOpening } from "@/lib/token-accept";

/** Allowlisted tenant RPC with the pocket's own tenant token (never the operator's). */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const body = (await request.json().catch(() => null)) as { method?: unknown; params?: unknown } | null;
  if (!body || typeof body.method !== "string" || !Array.isArray(body.params)) return jsonError(400, "Malformed hub request");
  try {
    const role = pocketRole(request);
    await touchPocket(user.id, role);
    // A token opening waits for the hub to accept it with its own tokens (lib/token-accept.ts):
    // look for it while the opening call itself waits for the funding transaction.
    if (body.method === "open_channel_with_external_funding") {
      // A RUSD opening is checked first: a minimum, and one RUSD channel per pocket. Refused here,
      // the hub never sees it and puts none of its tokens in.
      const refused = await refuseTokenOpening(user.id, role, body.params[0]);
      if (refused) return jsonError(409, refused);
      void acceptTokenOpening(user.id, role, body.params[0]).catch((e: unknown) => log.error("token_opening_accept_failed", { error: String(e) }));
    }
    return Response.json({ result: await gateway.tenant(body.method, body.params, token) });
  } catch (e) {
    if (e instanceof HubError) {
      if (e.code !== "not_allowed") log.error("tenant_call_failed", { method: body.method, code: String(e.code), error: e.message });
      // A tenant token the hub refuses is the caller's problem, not the hub's (QA area G).
      if (/unauthori[sz]ed/i.test(e.message)) return jsonError(401, "This pocket's sign-in to the network has expired. Open your pocket again.");
      return jsonError(e.code === "not_allowed" ? 403 : 502, e.message);
    }
    throw e;
  }
}
