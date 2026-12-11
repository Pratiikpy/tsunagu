import { VIEW_RECONCILE_MS } from "@tsunagu/payments";
import { and, eq, inArray } from "drizzle-orm";
import { blocks, campaignParticipants, campaigns, paymentRequests } from "@tsunagu/db";
import { db, payments, requireUser } from "@/lib/server";
import { pendingPayouts } from "@/lib/splits";

/**
 * Work only the creator's pocket can do, collected for when it next opens: held payments of
 * orders that closed (deadline passed or closed early) must be cancelled so the money goes back.
 * The worker moves orders to closing; this hands the pocket the list. Collaborators' shares of
 * split sales are sent from this pocket too (LLD §6.6).
 */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  const closing = await db.select({ id: campaigns.id }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(eq(blocks.userId, user.id), inArray(campaigns.status, ["open", "filled", "closing"])));
  // Recompute first: a deadline may have passed since the worker last looked.
  for (const c of closing) await payments.reconcileCampaign(c.id, Date.now(), { maxAgeMs: VIEW_RECONCILE_MS }).catch(() => null);
  const rows = await db.select({ campaignId: campaigns.id, paymentHash: paymentRequests.paymentHash })
    .from(campaignParticipants)
    .innerJoin(campaigns, eq(campaignParticipants.campaignId, campaigns.id))
    .innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(blocks.userId, user.id), eq(campaigns.status, "closing"), inArray(paymentRequests.status, ["open", "waiting", "held"])));
  return Response.json({ cancel: rows, payouts: await pendingPayouts(user.id) });
}
