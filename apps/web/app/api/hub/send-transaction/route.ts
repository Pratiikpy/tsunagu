import { HubError } from "@tsunagu/gateway";
import { gateway, jsonError, log, requireUser } from "@/lib/server";

/**
 * Broadcast a transaction the pocket signed itself: returning its plain-CKB fee reserve to the
 * person's wallet. It moves only what its own signatures unlock, and the CKB node verifies it in
 * full before relaying it, so the server adds no authority by sending it.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { tx?: { inputs?: unknown[]; outputs?: unknown[]; witnesses?: unknown[] } } | null;
  const tx = body?.tx;
  if (!tx || !Array.isArray(tx.inputs) || !Array.isArray(tx.outputs) || !Array.isArray(tx.witnesses) || tx.inputs.length === 0 || tx.inputs.length > 64) {
    return jsonError(400, "Malformed transaction");
  }
  try {
    return Response.json({ result: await gateway.sendTransaction(tx) });
  } catch (e) {
    if (e instanceof HubError) {
      log.error("send_transaction_refused", { userId: user.id, error: e.message });
      return jsonError(502, "The network didn't accept that transaction. Nothing moved.");
    }
    throw e;
  }
}
