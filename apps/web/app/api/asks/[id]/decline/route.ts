import { and, eq, inArray } from "drizzle-orm";
import { asks, campaignParticipants, campaigns, paymentRequests } from "@tsunagu/db";
import { askView } from "@/lib/asks";
import { db, jsonError, payments, requireUser } from "@/lib/server";

/**
 * The creator can't do it: the request closes and the held money goes straight back. Returns the
 * payments her pocket must cancel (it does so at once, so nobody waits for the deadline).
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await askView((await params).id);
  if (!view || view.creatorId !== user.id) return jsonError(404, "No such request");
  if (view.answer || view.state === "answered") return jsonError(409, "This is already delivered and paid");
  if (!view.declined) {
    await db.update(asks).set({ declinedAt: new Date(), status: "declined" }).where(eq(asks.id, view.id));
    await db.update(campaigns).set({ closedReason: "declined" }).where(and(eq(campaigns.id, view.campaignId), inArray(campaigns.status, ["open", "filled"])));
  }
  await payments.reconcileCampaign(view.campaignId);
  const toCancel = await db.select({ paymentHash: paymentRequests.paymentHash }).from(campaignParticipants)
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaignParticipants.campaignId, view.campaignId), inArray(paymentRequests.status, ["open", "waiting", "held"])));
  return Response.json({ cancel: toCancel.map((r) => r.paymentHash) });
}
