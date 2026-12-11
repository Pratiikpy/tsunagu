import { and, eq } from "drizzle-orm";
import { campaignParticipants, paymentRequests } from "@tsunagu/db";
import { ownedCampaign } from "@/lib/campaign-owner";
import { campaignView } from "@/lib/campaigns";
import { db, jsonError, oracle, payments, requireUser } from "@/lib/server";

/**
 * The creator's pocket reports how settlement went. Money states come from the hub, not from this
 * report; the report only carries blame proofs, which the oracle checks before they are recorded.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const c = await ownedCampaign(user.id, (await params).id);
  if (!c) return jsonError(404, "No such order");
  const body = (await request.json().catch(() => null)) as { outcomes?: Array<{ paymentHash?: unknown; outcome?: unknown; proof?: unknown }> } | null;
  for (const o of body?.outcomes ?? []) {
    if (o.outcome !== "blame" || typeof o.paymentHash !== "string") continue;
    // The proof must be about this very hold of this very order (audit 06, L2): a valid proof for
    // another pledge can't stamp an honest joiner as "didn't open".
    if (!blameBelongs(o.proof, o.paymentHash, c)) continue;
    if (!(await oracle.verifyBlame(o.proof).catch(() => false))) continue; // an unverifiable claim is ignored
    const [p] = await db.select({ id: campaignParticipants.id }).from(campaignParticipants)
      .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
      .where(and(eq(campaignParticipants.campaignId, c.id), eq(paymentRequests.paymentHash, o.paymentHash)));
    if (p) await db.update(campaignParticipants).set({ blame: o.proof as object }).where(eq(campaignParticipants.id, p.id));
  }
  await payments.reconcileCampaign(c.id);
  return Response.json(await campaignView(c.id));
}

const bare = (h: unknown): string => (typeof h === "string" ? h.toLowerCase().replace(/^0x/, "") : "");

/** Is this blame proof's pledge bound to `paymentHash` and to this order's oracle key and nonce? */
function blameBelongs(proof: unknown, paymentHash: string, c: { oraclePubkey: string | null; oracleNonce: string | null }): boolean {
  const ctx = (proof as { pledge?: { context?: { payment_hash?: unknown; oracle_pubkey?: unknown; oracle_nonce?: unknown } } } | null)?.pledge?.context;
  if (!ctx || !c.oraclePubkey || !c.oracleNonce) return false;
  return bare(ctx.payment_hash) === bare(paymentHash) && bare(ctx.oracle_pubkey) === bare(c.oraclePubkey) && bare(ctx.oracle_nonce) === bare(c.oracleNonce);
}
