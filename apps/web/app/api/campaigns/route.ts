import { and, count, eq, inArray } from "drizzle-orm";
import { ASSET_INFO, formatAmount, MAX_OPEN_HOLDS_PER_CREATOR, parseJoinSetup, TIP_MIN, validateGoalDraft, validateGroupOrder, validateGroupOrderDraft } from "@tsunagu/core";
import { blocks, campaigns, paymentRequests } from "@tsunagu/db";
import { activePocket } from "@/lib/payments";
import { receivable } from "@/lib/charge";
import { db, jsonError, log, oracle, pocketSettings, requireUser } from "@/lib/server";
import { priced, RatesUnavailableError } from "@/lib/local-pricing";
import { readOrderLocal } from "@/lib/order-local";

/**
 * Start a group order. The creator's pocket sends her pledge public key; the oracle pre-commits
 * the nonce for this order's statement; nothing is published until both exist.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const isGoal = body?.kind === "goal";
  const amount = (v: unknown) => (typeof v === "string" && /^\d{1,30}$/.test(v) ? BigInt(v) : null);
  if (!body || typeof body.title !== "string" || typeof body.deadlineMs !== "number" || typeof body.creatorPledgeKey !== "string" || !/^0[23][0-9a-f]{64}$/.test(body.creatorPledgeKey)
    || (isGoal ? amount(body.targetAmount) === null || amount(body.minShare) === null : amount(body.unitPrice) === null || typeof body.target !== "number")) {
    return jsonError(400, "Missing or malformed details");
  }
  const description = typeof body.description === "string" ? body.description.trim() : "";
  // What joiners pay in: CKB, or RUSD where it is available here.
  const asset = body.asset === undefined || body.asset === "ckb" ? "ckb" : body.asset === "rusd" && pocketSettings.rusd ? "rusd" : null;
  if (!asset) return jsonError(400, "RUSD isn't available here");
  // A price set in her own money (ADR-223): the asset amount is worked out here at today's rate and
  // fixed for the order's life, since held money can't follow the rate. The client's figure must agree
  // with it closely, so she publishes the amount she was shown.
  const local = readOrderLocal(body.local, isGoal ? "goal" : "order");
  if (local === "invalid") return jsonError(400, "That currency or price isn't supported");
  if (local) {
    const sent: Record<string, bigint> = isGoal ? { targetAmount: amount(body.targetAmount) as bigint, minShare: amount(body.minShare) as bigint } : { unitPrice: amount(body.unitPrice) as bigint };
    let today: Record<string, bigint>;
    try { today = await priced<Record<string, bigint>>({ config: sent, local, asset }); } catch (e) {
      if (e instanceof RatesUnavailableError) return jsonError(503, e.message);
      throw e;
    }
    for (const [k, v] of Object.entries(today)) {
      const shown = sent[k];
      // More than 2% apart: the rate moved since the form was filled in.
      if (shown === undefined || (v > shown ? v - shown : shown - v) * 50n > v) return jsonError(409, "The exchange rate moved since you filled this in. Check the price and publish again.");
    }
    for (const [k, v] of Object.entries(today)) body[k] = v.toString();
  }
  const now = Date.now();
  const draft = isGoal
    ? { title: body.title.trim(), description, unitPrice: amount(body.minShare) as bigint, target: 0, targetAmount: amount(body.targetAmount) as bigint, deadlineMs: body.deadlineMs }
    : { title: body.title.trim(), description, unitPrice: amount(body.unitPrice) as bigint, target: body.target as number, targetAmount: null, deadlineMs: body.deadlineMs };
  const check = isGoal
    ? validateGoalDraft({ title: draft.title, description, target: draft.targetAmount as bigint, minShare: draft.unitPrice, deadlineMs: draft.deadlineMs }, now, ASSET_INFO[asset].symbol)
    : validateGroupOrderDraft(draft, now, ASSET_INFO[asset].symbol);
  if (!check.ok) return jsonError(400, check.reason);
  // What the organizer asks each joiner (ADR-192): a choice, a contact or delivery answer, and how many one person may hold.
  const joinAsk = parseJoinSetup(body.join);
  if ("error" in joinAsk) return jsonError(400, joinAsk.error);
  const join = isGoal ? { ...joinAsk.setup, maxPerJoiner: 1 } : joinAsk.setup;

  const pocket = await activePocket(user.id);
  if (!pocket?.tokenCiphertext) return jsonError(409, "Set up your pocket first: that is where the order's money is held");
  // Receiving room in the order's asset: the hub's side of the creator's channel in it (it shrinks
  // as holds arrive). A creator with no RUSD pocket has none in RUSD.
  const room = (await receivable(pocket, asset)) ?? 0n;
  if (asset !== "ckb" && room === 0n) return jsonError(409, "Add RUSD to your pocket first: that is where the order's RUSD is held");
  const [open] = await db.select({ n: count() }).from(paymentRequests)
    .where(and(eq(paymentRequests.payeeUserId, user.id), eq(paymentRequests.kind, "hold"), inArray(paymentRequests.status, ["open", "waiting", "held"])));
  if (isGoal) {
    // Each supporter of a goal is one more payment waiting in the pocket: none can start once the
    // creator's pocket is at its limit (joins are capped one by one, audit 05 P1-2).
    if ((open?.n ?? 0) >= MAX_OPEN_HOLDS_PER_CREATOR) return jsonError(400, `${MAX_OPEN_HOLDS_PER_CREATOR} payments are already waiting in your pocket. Let an order or goal finish first.`);
    // A goal must fit in the creator's receiving room as a whole.
    if ((draft.targetAmount as bigint) > room) return jsonError(400, `Your pocket can receive at most ${formatAmount(room, asset)} at once, so a ${formatAmount(draft.targetAmount as bigint, asset)} goal can't be reached in it. Lower the target.`);
  } else {
    const capacity = validateGroupOrder({ target: draft.target, deadlineMs: draft.deadlineMs, nowMs: now, unitPrice: draft.unitPrice, dustLimit: TIP_MIN - 1n, freeReceivingRoom: room, openHolds: open?.n ?? 0 });
    if (!capacity.ok) return jsonError(400, capacity.reason);
    if ((open?.n ?? 0) + draft.target > MAX_OPEN_HOLDS_PER_CREATOR) return jsonError(400, `At most ${MAX_OPEN_HOLDS_PER_CREATOR} payments can wait in your pocket at once`);
  }

  const oraclePubkey = await oracle.pubkey();
  const created = await db.transaction(async (tx) => {
    const [last] = await tx.select({ position: blocks.position }).from(blocks).where(eq(blocks.userId, user.id)).orderBy(blocks.position);
    const [block] = await tx.insert(blocks).values({
      userId: user.id, type: isGoal ? "goal" : "group_order", position: (last?.position ?? 0) - 1, status: "live", title: draft.title,
      config: { description: draft.description, join, ...(local ? { local, localSetAt: new Date(now).toISOString() } : {}) }, currency: asset,
    }).returning({ id: blocks.id });
    if (!block) throw new Error("block insert returned nothing");
    const [campaign] = await tx.insert(campaigns).values({
      blockId: block.id, kind: isGoal ? "goal" : "group_order", targetCount: isGoal ? null : draft.target, targetAmount: draft.targetAmount,
      unitPriceMinor: draft.unitPrice, deadlineAt: new Date(draft.deadlineMs),
      status: "open", oraclePubkey, creatorPledgeKey: body.creatorPledgeKey as string,
    }).returning({ id: campaigns.id, deadlineAt: campaigns.deadlineAt });
    if (!campaign) throw new Error("campaign insert returned nothing");
    // The statement the oracle will sign if, and only if, this order fills.
    const nonce = await oracle.precommit({ campaign_id: campaign.id, target: isGoal ? Number(draft.targetAmount) : draft.target, deadline_ms: campaign.deadlineAt.getTime() });
    await tx.update(campaigns).set({ oracleNonce: nonce }).where(eq(campaigns.id, campaign.id));
    return { id: campaign.id, blockId: block.id };
  }).catch((e: unknown) => { log.error("campaign_create_failed", { error: String(e) }); return null; });
  if (!created) return jsonError(502, "The order could not be started. Nothing was published; try again.");
  return Response.json(created, { status: 201 });
}
