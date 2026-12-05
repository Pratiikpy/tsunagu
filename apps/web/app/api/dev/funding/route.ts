import { createHash } from "node:crypto";
import { openingSigned, takeOpeningSlot } from "@/lib/dev-funding-queue";
import { gateway, jsonError, log, requireUser } from "@/lib/server";

/**
 * Development chain only: a stand-in for the user's own CKB wallet, where taken-out money lands.
 * A secp256k1 lock whose args come from the user id, so no key exists for it. Keeping it apart
 * from the funder's lock matters: money returning to the funder in small cells made later funding
 * transactions add a second funder input, which the hub rejects.
 */
function devWalletLock(userId: string, fundingLock: { code_hash: string; hash_type: string }) {
  const args = `0x${createHash("sha256").update(`tsunagu-dev-wallet:${userId}`).digest("hex").slice(0, 40)}`;
  return { code_hash: fundingLock.code_hash, hash_type: fundingLock.hash_type, args };
}

/**
 * Development chain only. Fiber's fixture node funds the pocket's channel so the whole flow can
 * run without a real wallet. On testnet the user's own CKB wallet signs instead (HUMAN H-1, T-8).
 */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (!gateway.dev) return jsonError(404, "Not available");
  // The first step of opening a pocket: wait for the previous opening to land (lib/dev-funding-queue).
  await takeOpeningSlot();
  const info = (await gateway.dev.nodeInfo()) as { default_funding_lock_script: { code_hash: string; hash_type: string } };
  return Response.json({ fundingLockScript: info.default_funding_lock_script, walletLockScript: devWalletLock(user.id, info.default_funding_lock_script) });
}

export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (!gateway.dev) return jsonError(404, "Not available");
  const body = (await request.json().catch(() => null)) as { unsigned_funding_tx?: unknown } | null;
  if (!body?.unsigned_funding_tx) return jsonError(400, "Missing funding transaction");
  try {
    const signed = await gateway.dev.signFunding(body.unsigned_funding_tx);
    openingSigned(body.unsigned_funding_tx);
    return Response.json(signed);
  } catch (e) {
    // Development chain only: show what the fixture refused, to debug the integration.
    log.error("dev_funding_refused", { error: String(e), tx: JSON.stringify(body.unsigned_funding_tx).slice(0, 600) });
    return jsonError(502, "The development funder refused the transaction");
  }
}
