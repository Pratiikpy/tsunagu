import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { SHIP_NOTE_MAX_LENGTH } from "@tsunagu/core";
import { blocks, campaignParticipants, campaigns, joinDetails, paymentRequests } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * One joiner's place, worked by the organizer or the joiner (ADR-162):
 * - "release" (organizer, open order, held joiner): she lets this person go. The answer carries the
 *   hold's payment hash; her pocket then cancels it, and the money is the joiner's again.
 * - "ship" (organizer, charged joiner): marked sent, with a note.
 * - "receive" (the joiner, once marked sent): confirmed it arrived, which counts on her record.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; pid: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { id, pid } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f-]{36}$/.test(pid)) return jsonError(404, "No such joiner");
  const [row] = await db.select({ p: campaignParticipants, c: campaigns, owner: blocks.userId, hash: paymentRequests.paymentHash, req: paymentRequests.status })
    .from(campaignParticipants).innerJoin(campaigns, eq(campaignParticipants.campaignId, campaigns.id)).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaignParticipants.id, pid), eq(campaignParticipants.campaignId, id)));
  const isOwner = row?.owner === user.id;
  const isJoiner = row?.p.payerUserId === user.id;
  if (!row || (!isOwner && !isJoiner) || row.c.kind !== "group_order") return jsonError(404, "No such joiner");
  const body = (await request.json().catch(() => null)) as { action?: unknown; note?: unknown } | null;
  const action = body?.action;
  const now = new Date();
  const ensure = () => db.insert(joinDetails).values({ participantId: pid }).onConflictDoNothing();

  if (action === "release") {
    if (!isOwner) return jsonError(403, "Only the organizer can let someone go");
    if (row.c.status !== "open" || row.c.deadlineAt <= now) return jsonError(409, "Someone can be let go only while the order is still filling");
    if (row.p.status !== "held" || row.req !== "held") return jsonError(409, "Only money that is held can be let go");
    await ensure();
    await db.update(joinDetails).set({ releasedAt: now }).where(and(eq(joinDetails.participantId, pid), isNull(joinDetails.releasedAt)));
    return Response.json({ paymentHash: row.hash });
  }
  if (action === "ship") {
    if (!isOwner) return jsonError(403, "Only the organizer marks it sent");
    if (row.p.status !== "paid") return jsonError(409, "Only a charged joiner's order can be marked sent");
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (note.length > SHIP_NOTE_MAX_LENGTH) return jsonError(400, `Keep the note under ${SHIP_NOTE_MAX_LENGTH + 1} characters`);
    await ensure();
    const done = await db.update(joinDetails).set({ shippedAt: now, shipNote: note || null }).where(and(eq(joinDetails.participantId, pid), isNull(joinDetails.shippedAt))).returning();
    if (!done.length) return jsonError(409, "Already marked sent");
    return Response.json({ shippedAt: now.toISOString() });
  }
  if (action === "receive") {
    // Confirmed only after it was marked sent, as for shop orders (ADR-43).
    if (!isJoiner) return jsonError(403, "Only the joiner confirms it arrived");
    const done = await db.update(joinDetails).set({ receivedAt: now })
      .where(and(eq(joinDetails.participantId, pid), isNull(joinDetails.receivedAt), isNotNull(joinDetails.shippedAt))).returning();
    if (!done.length) return jsonError(409, "The organizer hasn't marked it sent yet, or you already confirmed it");
    return Response.json({ receivedAt: now.toISOString() });
  }
  return jsonError(400, "Unknown action");
}
