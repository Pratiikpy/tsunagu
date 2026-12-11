import { and, eq, gt, inArray, or, sql } from "drizzle-orm";
import { formatAmount, holdFinalExpiryDelta, parseJoinInput, platformFee, TIP_MAX } from "@tsunagu/core";
import { joinSetupOf, saveJoinDetails, unitsOf } from "@/lib/join-details";
import { asks, campaignParticipants, campaigns, paymentRequests } from "@tsunagu/db";
import { assertHoldRoom, assertPayerCap, HoldLimitError } from "@tsunagu/payments";
import { campaignView, releaseDeadJoins } from "@/lib/campaigns";
import { activePocket } from "@/lib/payments";
import { db, jsonError, log, payments, pocketSettings, requireUser } from "@/lib/server";
import { chargeContext, chargeErrorResponse, ensureInvoice, HOLD_ROOM_WINDOW_MS, isDuplicate, reserveRoom, sleepIfAway, SlotRetiredError } from "@/lib/charge";

const hex64 = /^[0-9a-f]{64}$/;

const ORDER_FULL = "This order is full. Nothing was taken from you.";
const ORDER_FULL_FOR_NOW = "Every place in this order is taken right now. If someone's payment doesn't go through, a place opens again. Nothing was taken from you.";
class OrderFullError extends Error {}
/** The order was confirmed, closed or past its deadline by the time the join took its lock. */
class OrderClosedError extends Error {}

/**
 * A place in a group order is taken by money held (or paid) for it, money on its way to an away
 * creator, or a join started in the last few minutes whose payment may still arrive (the same
 * window receiving room is kept for it, ADR-25). A join that failed, or was abandoned, frees it.
 */
function placeTaken(now: Date) {
  return or(
    inArray(paymentRequests.status, ["held", "paid", "waiting"]),
    and(eq(paymentRequests.status, "open"), gt(paymentRequests.createdAt, new Date(now.getTime() - HOLD_ROOM_WINDOW_MS))),
  );
}

/**
 * Join a group order. The fan's pocket made a secret, kept it, and sent only its hash and a pledge
 * that seals it so that only the creator's key plus the oracle's "filled" signature can open it.
 * The pledge must be bound to exactly this order; then the creator's hold invoice is created on
 * the fan's hash, and the fan pays it as a hold.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const idem = request.headers.get("idempotency-key");
  if (!idem || idem.length > 100) return jsonError(400, "Missing Idempotency-Key");
  const [already] = await db.select().from(paymentRequests).where(and(eq(paymentRequests.payerUserId, user.id), eq(paymentRequests.idempotencyKey, idem)));
  if (already) {
    // A repeat of a join whose invoice the first tap is still making (or never made): finish it, and
    // say the lock time it was made with.
    const deadlineMs = already.holdDeadlineAt?.getTime() ?? already.expiresAt.getTime();
    const delta = holdFinalExpiryDelta(deadlineMs, Date.now());
    try {
      const issued = await ensureInvoice(already, "Group order", delta);
      return Response.json({ id: issued.id, invoice: issued.invoiceAddress, paymentHash: issued.paymentHash, price: (issued.assetAmount + issued.platformFee).toString(), assetId: issued.assetId,
        ...(already.invoiceAddress ? {} : { deadlineMs, finalExpiryDeltaMs: delta }) });
    } catch (e) {
      const answer = e instanceof SlotRetiredError ? jsonError(409, "This join couldn't be started. Nothing was taken; start it again.") : chargeErrorResponse(e, "join_hub_error");
      if (answer) return answer;
      throw e;
    }
  }

  const c = await campaignView((await params).id);
  if (!c) return jsonError(404, "No such order");
  if (c.creatorId === user.id) return jsonError(400, "You can't join your own order");
  if ((c.status !== "open" && c.status !== "filled") || Date.parse(c.deadline) <= Date.now()) return jsonError(409, "This order has closed");
  const mine = await db.select({ id: campaignParticipants.id, status: campaignParticipants.status, requestId: campaignParticipants.paymentRequestId }).from(campaignParticipants)
    .where(and(eq(campaignParticipants.campaignId, c.id), eq(campaignParticipants.payerUserId, user.id), inArray(campaignParticipants.status, ["joining", "held", "paid"])));
  for (const place of mine) {
    // A join whose payment never left the fan's pocket is given up, so joining again works; one on
    // its way, held or paid is kept.
    if (place.status !== "joining" || !place.requestId || (await payments.abandonJoin(place.requestId, user.id)) !== "failed") {
      return jsonError(409, place.status === "joining" ? "Your earlier join is still on its way. Give it a minute, then look again." : "You're already in this order");
    }
  }
  // A group order takes as many people as it needs, no more (ADR-34). A goal keeps taking support
  // until the creator confirms it: going past its amount is normal for a goal. Checked after the
  // fan's own unsent join was given up, which frees its place; the locked insert below checks again.
  // Someone else's join cut off before it paid holds a place no money is coming for: give it up
  // first, so a newcomer isn't told every place is taken (QA area D, D-2).
  if (c.kind === "group_order") await releaseDeadJoins({ campaignId: c.id }).catch(log.failed("dead_joins_release_failed", { campaignId: c.id }));
  const fresh = mine.length ? await campaignView(c.id) : c;
  if (c.kind === "group_order" && (!fresh || fresh.status === "filled" || fresh.joined >= fresh.target)) return jsonError(409, ORDER_FULL);
  // A question's hold is for the person who asked it, and no one else.
  if (c.kind === "ask") {
    const [mineAsk] = await db.select({ id: asks.id }).from(asks).where(and(eq(asks.campaignId, c.id), eq(asks.payerUserId, user.id)));
    if (!mineAsk) return jsonError(403, "This question belongs to someone else");
  }

  const body = (await request.json().catch(() => null)) as { pledge?: unknown; paymentHash?: unknown; amount?: unknown; quantity?: unknown; option?: unknown; contact?: unknown } | null;
  // How many, which choice, and where to reach them, as the organizer asked (ADR-192). Checked before anything is held.
  const joinAsk = await joinSetupOf(c.id);
  const asked = parseJoinInput(c.kind === "group_order" ? joinAsk : { ...joinAsk, maxPerJoiner: 1 }, body, c.kind === "group_order" ? Math.max(0, (fresh?.target ?? c.target) - (fresh?.joined ?? c.joined)) : null);
  if ("error" in asked) return jsonError(400, asked.error);
  const units = asked.input.quantity;
  const pledge = body?.pledge as { context?: Record<string, unknown> } | undefined;
  const ctx = pledge?.context;
  const hash = typeof body?.paymentHash === "string" ? body.paymentHash.replace(/^0x/, "") : "";
  const st = ctx?.statement as Record<string, unknown> | undefined;
  const bound = ctx && st && hex64.test(hash) && ctx.payment_hash === hash
    && st.campaign_id === c.terms.statement.campaign_id && st.target === c.terms.statement.target && st.deadline_ms === c.terms.statement.deadline_ms
    && ctx.oracle_pubkey === c.terms.oracle_pubkey && ctx.oracle_nonce === c.terms.oracle_nonce && ctx.creator_pubkey === c.terms.creator_pubkey;
  if (!bound) return jsonError(400, "That pledge is not for this order");

  const creatorPocket = await activePocket(c.creatorId);
  if (!creatorPocket?.tokenCiphertext) return jsonError(409, `${c.creatorName} hasn't set up their pocket yet`);
  // A group order has one price; a goal takes any share from its minimum up to 100,000. Both are in
  // the order's own asset, and its held payments travel in that asset's channel.
  const asset = c.assetId;
  let price = BigInt(c.unitPrice) * BigInt(units);
  if (c.kind === "goal") {
    const share = typeof body?.amount === "string" && /^\d{1,30}$/.test(body.amount) ? BigInt(body.amount) : null;
    if (share === null || share < price) return jsonError(400, `Shares are at least ${formatAmount(price, asset)}`);
    if (share > TIP_MAX) return jsonError(400, `Shares are at most ${formatAmount(TIP_MAX, asset)}`);
    price = share;
  }
  const { fee, payeeAmount } = platformFee(price, pocketSettings.platformFeeBasisPoints);
  const deadline = Date.parse(c.deadline);
  const now = Date.now();
  const finalExpiryDeltaMs = holdFinalExpiryDelta(deadline, now);
  const description = `${c.title} (${c.kind === "ask" ? "question" : c.kind === "goal" ? "goal" : "group order"})`;
  try {
    // The hub is read before the transaction and written after it (audit 05, P1-1 and P2-3): the
    // creator's room first, then the join is recorded under the locks, then its hold invoice is made.
    const context = await chargeContext(creatorPocket, asset);
    const created = await db.transaction(async (tx) => {
      // The order is read again under its row lock: a join never lands after a confirm, a close or
      // the deadline (audit 05, P2-8).
      const [order] = await tx.select({ status: campaigns.status, deadlineAt: campaigns.deadlineAt, confirmedAt: campaigns.confirmedAt, closedReason: campaigns.closedReason })
        .from(campaigns).where(eq(campaigns.id, c.id)).for("update");
      if (!order || (order.status !== "open" && order.status !== "filled") || order.confirmedAt || order.closedReason || order.deadlineAt.getTime() <= Date.now()) throw new OrderClosedError();
      // The places are counted and taken under one lock per order, so two fans can't both take the last one.
      if (c.kind === "group_order") {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`campaign-join:${c.id}`}))`);
        const [taken] = await tx.select({ n: unitsOf }).from(campaignParticipants)
          .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
          .where(and(eq(campaignParticipants.campaignId, c.id), placeTaken(new Date())));
        if ((taken?.n ?? 0) + units > c.target) throw new OrderFullError();
      }
      await assertPayerCap(tx, user.id);
      // Held money also has to fit what the creator's pocket can receive (with the holds already in
      // it, and joins asked for a moment ago that haven't arrived yet), and the number of payments
      // held in her pocket stays under the cap, whatever kind of order they are for (P1-2). The room
      // lock taken here serialises every hold to her pocket, so the count can't be raced past.
      await reserveRoom(tx, c.creatorId, creatorPocket, payeeAmount, asset, context.limit);
      await assertHoldRoom(tx, c.creatorId);
      const [req] = await tx.insert(paymentRequests).values({
        payeeUserId: c.creatorId, payerUserId: user.id, blockId: c.blockId, purpose: c.kind, paymentHash: `0x${hash}`, hashAlgorithm: "sha256",
        invoiceAddress: null, assetId: asset, assetAmount: payeeAmount, kind: "hold", holdDeadlineAt: new Date(deadline),
        expiresAt: new Date(deadline), platformFee: fee, idempotencyKey: idem, quote: context.quote,
      }).returning();
      if (!req) throw new Error("payment request insert returned nothing");
      const [placed] = await tx.insert(campaignParticipants).values({ campaignId: c.id, payerUserId: user.id, paymentRequestId: req.id, status: "joining", pledge: pledge as object, quantity: units }).returning({ id: campaignParticipants.id });
      if (placed) await saveJoinDetails(tx, placed.id, asked.input);
      // A question belongs to the person who asked it.
      if (c.kind === "ask") await tx.update(asks).set({ paymentRequestId: req.id }).where(and(eq(asks.campaignId, c.id), eq(asks.payerUserId, user.id)));
      return req;
    });
    const issued = await ensureInvoice(created, description, finalExpiryDeltaMs);
    // T-16: while the creator is away, keep her runtime asleep so the payment waits, bounded.
    await sleepIfAway(creatorPocket);
    return Response.json({ id: issued.id, invoice: issued.invoiceAddress, paymentHash: issued.paymentHash, price: price.toString(), deadlineMs: deadline, finalExpiryDeltaMs, assetId: asset });
  } catch (e) {
    if (e instanceof OrderFullError) return jsonError(409, ORDER_FULL_FOR_NOW);
    if (e instanceof OrderClosedError) return jsonError(409, "This order has closed. Nothing was taken from you.");
    if (e instanceof HoldLimitError) return jsonError(409, e.message);
    // The fan's hash already carried a different invoice: this join can't use it.
    if (e instanceof SlotRetiredError) return jsonError(409, "This join couldn't be started. Nothing was taken; start it again.");
    if (isDuplicate(e)) return jsonError(409, "That payment is already in progress");
    const answer = chargeErrorResponse(e, "join_hub_error");
    if (answer) return answer;
    throw e;
  }
}
