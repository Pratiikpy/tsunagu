import { and, eq, inArray } from "drizzle-orm";
import { campaignParticipants, campaigns, paymentRequests } from "@tsunagu/db";
import { ownedCampaign } from "@/lib/campaign-owner";
import { db, jsonError, payments, requireUser } from "@/lib/server";

/**
 * Close an order and give everyone's money back: early, at the creator's choice, or after its
 * deadline. Returns the payments her pocket must cancel. A confirmed order cannot be closed.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const c = await ownedCampaign(user.id, (await params).id);
  if (!c) return jsonError(404, "No such order");
  if (c.confirmedAt) return jsonError(409, "This order is confirmed and settling, so it can't be closed");
  if (c.status === "open" || c.status === "filled") {
    const early = Date.now() < c.deadlineAt.getTime();
    await db.update(campaigns).set({ closedReason: early ? "closed_early" : "deadline" }).where(eq(campaigns.id, c.id));
  }
  await payments.reconcileCampaign(c.id);
  const toCancel = await db.select({ paymentHash: paymentRequests.paymentHash }).from(campaignParticipants)
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaignParticipants.campaignId, c.id), inArray(paymentRequests.status, ["open", "waiting", "held"])));
  return Response.json({ cancel: toCancel.map((r) => r.paymentHash) });
}
