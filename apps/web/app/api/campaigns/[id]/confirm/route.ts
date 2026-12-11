import { statementTarget } from "@tsunagu/core";
import { eq } from "drizzle-orm";
import { asks } from "@tsunagu/db";
import { ownedCampaign } from "@/lib/campaign-owner";
import { heldPledges } from "@/lib/campaigns";
import { db, jsonError, log, oracle, payments, requireUser } from "@/lib/server";

/**
 * The creator confirms a filled order. The fill is recomputed from hub reads first; then the order is
 * moved to `settling` by one conditional update that only a filled order still before its deadline
 * passes (audit 05, P1-4). Only after that does the oracle sign this order's statement, so a
 * signature never exists for an order the worker is closing. The creator's pocket then opens each
 * pledge with her key and the signature, and settles. Repeating the call returns the same signature.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const c = await ownedCampaign(user.id, (await params).id);
  if (!c) return jsonError(404, "No such order");
  const state = await payments.reconcileCampaign(c.id);
  if (state !== "filled" && state !== "settling" && state !== "partial") return jsonError(409, "This order hasn't filled, so its money can't be taken");
  // A question is taken only once it is answered: the oracle signs nothing before that.
  if (c.kind === "ask") {
    const [a] = await db.select({ answeredAt: asks.answeredAt }).from(asks).where(eq(asks.campaignId, c.id));
    if (!a?.answeredAt) return jsonError(409, "Answer the question first; then you're paid");
  }
  const settlement = await payments.beginSettlement(c.id);
  if (settlement.outcome === "refused") return jsonError(409, "This order closed before it was confirmed, so its money goes back. Nothing was taken.");
  let attestation = settlement.outcome === "already" ? (await ownedCampaign(user.id, c.id))?.attestation ?? null : null;
  if (!attestation) {
    const target = c.kind === "goal" ? c.targetAmount : c.kind === "ask" ? 1n : c.targetCount;
    if (!c.oracleNonce || target === null) return jsonError(500, "This order is missing its oracle commitment");
    try {
      const signed = await oracle.sign({ campaign_id: c.id, target: statementTarget(target), deadline_ms: c.deadlineAt.getTime() }, c.oracleNonce);
      attestation = (await payments.recordAttestation(c.id, signed)) as typeof attestation;
    } catch (e) {
      log.error("oracle_sign_failed", { campaign: c.id, error: String(e) });
      // Nothing was signed: the order goes back to filled, so its deadline still returns the holds.
      if (settlement.outcome === "started" && settlement.confirmedAt) await payments.undoSettlement(c.id, settlement.confirmedAt).catch(log.failed("settlement_undo_failed", { campaign: c.id }));
      return jsonError(502, "The confirmation could not be signed. Nothing was taken; try again.");
    }
    await payments.reconcileCampaign(c.id);
  }
  return Response.json({ attestation, holds: (await heldPledges(c.id)).map((h) => ({ paymentHash: h.paymentHash, pledge: h.pledge })) });
}
