import { gateway, jsonError, log, requireUser } from "@/lib/server";

/**
 * Development chain only. Fiber's fixture node funds the pocket's channel so the whole flow can
 * run without a real wallet. On testnet the user's own CKB wallet signs instead (HUMAN H-1, T-8).
 */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (!gateway.dev) return jsonError(404, "Not available");
  const info = (await gateway.dev.nodeInfo()) as { default_funding_lock_script: unknown };
  return Response.json({ fundingLockScript: info.default_funding_lock_script });
}

export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (!gateway.dev) return jsonError(404, "Not available");
  const body = (await request.json().catch(() => null)) as { unsigned_funding_tx?: unknown } | null;
  if (!body?.unsigned_funding_tx) return jsonError(400, "Missing funding transaction");
  try {
    return Response.json(await gateway.dev.signFunding(body.unsigned_funding_tx));
  } catch (e) {
    // Development chain only: show what the fixture refused, to debug the integration.
    log.error("dev_funding_refused", { error: String(e), tx: JSON.stringify(body.unsigned_funding_tx).slice(0, 600) });
    return jsonError(502, "The development funder refused the transaction");
  }
}
