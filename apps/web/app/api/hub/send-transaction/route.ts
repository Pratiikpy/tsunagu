import { reserveSweepRefusal, sweepOutPoints, type SpentCell, type SweepTx } from "@tsunagu/core";
import { HubError } from "@tsunagu/gateway";
import { chainReadsAllowed } from "@/lib/user-limit";
import { gateway, jsonError, log, requireUser } from "@/lib/server";

type LiveCell = { status?: string; cell?: { output?: { lock?: SpentCell["lock"]; type?: SpentCell["lock"] | null }; data?: { content?: string } | null } } | null;

/**
 * Broadcast a transaction the pocket signed itself: returning its plain-CKB fee reserve to the
 * person's wallet. It moves only what its own signatures unlock, and the CKB node verifies it in
 * full before relaying it. Only that one shape is relayed (audit 06, L4; @tsunagu/core
 * reserveSweepRefusal): every input is read from the chain first, and a transaction that spends
 * anything but plain cells under one secp256k1 key, or pays anything but one plain output, is
 * refused here, so the server is no relay for arbitrary transactions.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { tx?: SweepTx & { inputs?: unknown[]; outputs?: unknown[]; witnesses?: unknown[] } } | null;
  const tx = body?.tx;
  const points = tx && Array.isArray(tx.inputs) && Array.isArray(tx.outputs) && Array.isArray(tx.witnesses) ? sweepOutPoints(tx) : null;
  if (!tx || !points || points.length === 0 || points.length > 64) return jsonError(400, "Malformed transaction");
  if (!chainReadsAllowed(user.id, points.length + 1)) return jsonError(429, "Too many chain reads in a minute. Wait a moment, then try again.");
  try {
    const spent: SpentCell[] = [];
    for (const p of points) {
      const live = (await gateway.ckb("get_live_cell", [p, true])) as LiveCell;
      const out = live?.status === "live" ? live.cell?.output : undefined;
      if (!out?.lock) break;
      spent.push({ lock: out.lock, type: out.type ?? null, data: live?.cell?.data?.content ?? "0x" });
    }
    const refusal = reserveSweepRefusal(tx, spent);
    if (refusal) {
      log.error("send_transaction_shape_refused", { userId: user.id, reason: refusal });
      return jsonError(400, `Tsunagu only sends a pocket's fee reserve home. ${refusal}. Nothing moved.`);
    }
    return Response.json({ result: await gateway.sendTransaction(tx) });
  } catch (e) {
    if (e instanceof HubError) {
      log.error("send_transaction_refused", { userId: user.id, error: e.message });
      return jsonError(502, "The network didn't accept that transaction. Nothing moved.");
    }
    throw e;
  }
}
