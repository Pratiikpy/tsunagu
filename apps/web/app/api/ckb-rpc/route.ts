import { HubError } from "@tsunagu/gateway";
import { gateway, requireUser } from "@/lib/server";
import { chainReadsAllowed } from "@/lib/user-limit";

type JsonRpcRequest = { jsonrpc?: string; id?: unknown; method?: unknown; params?: unknown };

/**
 * A standard JSON-RPC endpoint for the person's CKB wallet signer (CCC) in the browser. The page's
 * Content Security Policy lets it talk only to Tsunagu, so the wallet reads the chain through here.
 * Read-only: the same allowlist as the pocket's own chain reads (packages/gateway). Signed-in only.
 */
async function answer(req: JsonRpcRequest): Promise<unknown> {
  const id = req.id ?? null;
  if (typeof req.method !== "string" || !Array.isArray(req.params ?? [])) {
    return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid request" } };
  }
  try {
    return { jsonrpc: "2.0", id, result: await gateway.ckb(req.method, (req.params ?? []) as unknown[]) };
  } catch (e) {
    if (e instanceof HubError && e.code === "not_allowed") return { jsonrpc: "2.0", id, error: { code: -32601, message: e.message } };
    if (e instanceof HubError) return { jsonrpc: "2.0", id, error: { code: -32000, message: "The chain did not answer" } };
    throw e;
  }
}

export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as JsonRpcRequest | JsonRpcRequest[] | null;
  if (!body) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  // Each request of a batch is one chain read (audit 06, L5).
  if (!chainReadsAllowed(user.id, Array.isArray(body) ? Math.max(1, Math.min(body.length, 50)) : 1)) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32005, message: "Too many chain reads in a minute" } }, { status: 429 });
  }
  if (Array.isArray(body)) {
    if (body.length === 0 || body.length > 50) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Send 1 to 50 requests" } }, { status: 400 });
    return Response.json(await Promise.all(body.map(answer)));
  }
  return Response.json(await answer(body));
}
