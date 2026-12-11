import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { bookableSlots, requestDeadline, validateBrief } from "@tsunagu/core";
import { asks, blocks, campaigns, paymentRequests, users } from "@tsunagu/db";
import { listAskBlocks } from "@/lib/blocks";
import { activePocket } from "@/lib/payments";
import { db, jsonError, log, oracle, requireUser } from "@/lib/server";
import { priced, RatesUnavailableError } from "@/lib/local-pricing";
import { isBlockedFromRequests } from "@/lib/request-safety";

/**
 * Ask a creator a question, commission a piece or book a session (design board F_Ask). Each
 * request gets its own one-person hold: the oracle pre-commits for it now, and signs only once the
 * creator has delivered (an answer, a piece, a session done). The asker then joins that hold
 * through the usual join call, so their secret never leaves their device.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { handle?: unknown; blockId?: unknown; question?: unknown; slotAt?: unknown } | null;
  if (typeof body?.handle !== "string" || typeof body.blockId !== "string" || typeof body.question !== "string") return jsonError(400, "Missing request");
  const [creator] = await db.select({ id: users.id, name: users.displayName, handle: users.handle }).from(users).where(eq(users.handle, body.handle));
  if (!creator) return jsonError(404, "No one has this link");
  if (creator.id === user.id) return jsonError(400, "You can't ask yourself");
  // Someone she blocked (ADR-226) is told plainly, before any money is held.
  if (await isBlockedFromRequests(creator.id, user.id)) return jsonError(403, `${creator.name || creator.handle} isn't taking requests from you.`);
  const block = (await listAskBlocks(creator.id, { liveOnly: true })).find((b) => b.id === body.blockId);
  if (!block) return jsonError(404, "This isn't taking requests right now");
  const kind = block.config.kind;
  const check = validateBrief(kind, body.question);
  if (!check.ok) return jsonError(400, check.reason);
  const now = Date.now();
  let slotAt: Date | null = null;
  if (kind === "booking") {
    if (typeof body.slotAt !== "string" || !bookableSlots(block.config, now).includes(body.slotAt)) return jsonError(400, "Pick one of the times on offer");
    slotAt = new Date(body.slotAt);
  }
  if (!(await activePocket(creator.id))?.tokenCiphertext) return jsonError(409, `${creator.name || creator.handle} hasn't set up their pocket yet`);
  // Only so many questions wait at once; the rest wait for a free spot. A request counts while money
  // is on its way or held for it, or for 15 minutes while its hold may still start: requests whose
  // hold never started or failed can't fill the creator's spots.
  const [open] = await db.select({ n: count() }).from(asks).innerJoin(campaigns, eq(asks.campaignId, campaigns.id))
    .leftJoin(paymentRequests, eq(asks.paymentRequestId, paymentRequests.id))
    .where(and(eq(asks.blockId, block.id), inArray(campaigns.status, ["open", "filled", "settling"]),
      sql`(${paymentRequests.status} in ('open', 'waiting', 'held') or (${asks.paymentRequestId} is null and ${asks.createdAt} > now() - interval '15 minutes'))`));
  if ((open?.n ?? 0) >= block.config.maxOpen) return jsonError(409, `${creator.name || creator.handle} has ${block.config.maxOpen} requests open. Try again soon.`);

  const deadline = new Date(requestDeadline(block.config, now, slotAt?.getTime()));
  // A held request's price is fixed in CKB now, at today's rate when it is priced locally.
  let price: bigint;
  try { price = (await priced(block)).price; } catch (e) {
    if (e instanceof RatesUnavailableError) return jsonError(503, e.message);
    throw e;
  }
  try {
    const oraclePubkey = await oracle.pubkey();
    const created = await db.transaction(async (tx) => {
      if (slotAt) {
        // One person per time: lock the block, then check nobody holds or has had this time.
        await tx.select({ id: blocks.id }).from(blocks).where(eq(blocks.id, block.id)).for("update");
        const [taken] = await tx.select({ n: count() }).from(asks).innerJoin(campaigns, eq(asks.campaignId, campaigns.id))
          .where(and(eq(asks.blockId, block.id), eq(asks.slotAt, slotAt), isNull(asks.declinedAt),
            inArray(campaigns.status, ["open", "filled", "settling", "complete", "partial"]),
            // A booking whose money never started holds its time only while it may still be paid.
            sql`(${asks.paymentRequestId} is not null or ${asks.createdAt} > now() - interval '15 minutes')`));
        if ((taken?.n ?? 0) > 0) return { taken: true } as const;
      }
      const [c] = await tx.insert(campaigns).values({
        blockId: block.id, kind: "ask", unitPriceMinor: price, deadlineAt: deadline, status: "open",
        oraclePubkey, creatorPledgeKey: block.config.creatorPledgeKey,
      }).returning({ id: campaigns.id });
      if (!c) throw new Error("campaign insert returned nothing");
      const nonce = await oracle.precommit({ campaign_id: c.id, target: 1, deadline_ms: deadline.getTime() });
      await tx.update(campaigns).set({ oracleNonce: nonce }).where(eq(campaigns.id, c.id));
      const [a] = await tx.insert(asks).values({
        blockId: block.id, payerUserId: user.id, campaignId: c.id, kind, question: (body.question as string).trim(), slotAt, answerDeadlineAt: deadline, status: "open",
      }).returning({ id: asks.id });
      return { campaignId: c.id, askId: a?.id };
    });
    if ("taken" in created) return jsonError(409, "Someone just booked that time. Pick another.");
    return Response.json(created, { status: 201 });
  } catch (e) {
    log.error("ask_create_failed", { error: String(e) });
    return jsonError(502, "Your question couldn't be started. Nothing was taken; try again.");
  }
}
