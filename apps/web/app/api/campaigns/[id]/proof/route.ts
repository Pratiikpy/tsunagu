import { eq } from "drizzle-orm";
import { assetOf } from "@tsunagu/core";
import { campaignParticipants, campaigns, paymentRequests } from "@tsunagu/db";
import { db, jsonError } from "@/lib/server";

/**
 * A confirmed order's fill proof, public (ADR-5): the statement the oracle signed, its key, the
 * nonce it committed to when the order opened, its signature, and the hashes of the payments that
 * were held. Anyone can check the signature (the order page does it in the reader's own browser).
 * Questions and requests are private, so they have no public proof.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such order");
  const [c] = await db.select().from(campaigns).where(eq(campaigns.id, id));
  if (!c || c.kind === "ask") return jsonError(404, "No such order");
  if (!c.attestation || !c.oraclePubkey || !c.oracleNonce) return jsonError(409, "This order hasn't been confirmed, so there is no proof yet");
  const target = c.kind === "goal" ? c.targetAmount : c.targetCount;
  const holds = await db.select({ paymentHash: paymentRequests.paymentHash, status: paymentRequests.status, assetId: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee })
    .from(campaignParticipants).innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(eq(campaignParticipants.campaignId, c.id));
  return Response.json({
    statement: { campaign_id: c.id, target: Number(target), deadline_ms: c.deadlineAt.getTime() },
    kind: c.kind,
    oraclePubkey: c.oraclePubkey,
    committedNonce: c.oracleNonce,
    attestation: c.attestation,
    confirmedAt: c.confirmedAt?.toISOString() ?? null,
    holds: holds.map((h) => ({ paymentHash: h.paymentHash, status: h.status, assetId: assetOf(h.assetId), gross: (h.amount + h.fee).toString() })),
  }, { headers: { "cache-control": "no-store" } });
}
