import { and, eq } from "drizzle-orm";
import { campaignParticipants } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { db, jsonError, log, payments, requireUser } from "@/lib/server";

/**
 * The fan's pocket could not pay their join: give the place up so the order counts true and the
 * fan can join again. Refused for anything already on its way, held or paid (payments.abandonJoin).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { requestId?: unknown } | null;
  const requestId = typeof body?.requestId === "string" && /^[0-9a-f-]{36}$/.test(body.requestId) ? body.requestId : null;
  if (!requestId) return jsonError(400, "Missing join");
  const campaignId = (await params).id;
  const [place] = await db.select({ id: campaignParticipants.id }).from(campaignParticipants)
    .where(and(eq(campaignParticipants.campaignId, campaignId), eq(campaignParticipants.paymentRequestId, requestId), eq(campaignParticipants.payerUserId, user.id)));
  if (!place) return jsonError(404, "No such join");
  try {
    const status = await payments.abandonJoin(requestId, user.id);
    if (status === "not_yours") return jsonError(404, "No such join");
    return Response.json({ status });
  } catch (e) {
    if (e instanceof HubError) {
      log.error("join_abandon_hub_error", { error: e.message });
      return jsonError(502, "The network didn't answer. Your place is kept for now; try again in a moment.");
    }
    throw e;
  }
}
