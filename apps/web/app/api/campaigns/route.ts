import { and, count, eq, inArray } from "drizzle-orm";
import { MAX_OPEN_HOLDS_PER_CREATOR, TIP_MIN, validateGroupOrder, validateGroupOrderDraft } from "@tsunagu/core";
import { blocks, campaigns, paymentRequests } from "@tsunagu/db";
import { activePocket } from "@/lib/payments";
import { db, decryptToken, gateway, jsonError, log, oracle, requireUser } from "@/lib/server";

/**
 * Start a group order. The creator's pocket sends her pledge public key; the oracle pre-commits
 * the nonce for this order's statement; nothing is published until both exist.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.title !== "string" || typeof body.unitPrice !== "string" || !/^\d{1,30}$/.test(body.unitPrice)
    || typeof body.target !== "number" || typeof body.deadlineMs !== "number" || typeof body.creatorPledgeKey !== "string" || !/^0[23][0-9a-f]{64}$/.test(body.creatorPledgeKey)) {
    return jsonError(400, "Missing or malformed order details");
  }
  const draft = { title: body.title.trim(), description: typeof body.description === "string" ? body.description.trim() : "", unitPrice: BigInt(body.unitPrice), target: body.target, deadlineMs: body.deadlineMs };
  const now = Date.now();
  const check = validateGroupOrderDraft(draft, now);
  if (!check.ok) return jsonError(400, check.reason);

  const pocket = await activePocket(user.id);
  if (!pocket?.tokenCiphertext) return jsonError(409, "Set up your pocket first: that is where the order's money is held");
  // Receiving room: the hub's side of the creator's channel (it shrinks as holds arrive).
  const chans = (await gateway.tenant("list_channels", [{}], decryptToken(pocket.tokenCiphertext)).catch(() => null)) as { channels?: Array<{ remote_balance: string; state?: { state_name?: string } }> } | null;
  const room = (chans?.channels ?? []).filter((c) => c.state?.state_name === "ChannelReady").reduce((m, c) => (BigInt(c.remote_balance) > m ? BigInt(c.remote_balance) : m), 0n);
  const [open] = await db.select({ n: count() }).from(paymentRequests)
    .where(and(eq(paymentRequests.payeeUserId, user.id), eq(paymentRequests.kind, "hold"), inArray(paymentRequests.status, ["open", "waiting", "held"])));
  const capacity = validateGroupOrder({ target: draft.target, deadlineMs: draft.deadlineMs, nowMs: now, unitPrice: draft.unitPrice, dustLimit: TIP_MIN - 1n, freeReceivingRoom: room, openHolds: open?.n ?? 0 });
  if (!capacity.ok) return jsonError(400, capacity.reason);
  if ((open?.n ?? 0) + draft.target > MAX_OPEN_HOLDS_PER_CREATOR) return jsonError(400, `At most ${MAX_OPEN_HOLDS_PER_CREATOR} payments can wait in your pocket at once`);

  const oraclePubkey = await oracle.pubkey();
  const created = await db.transaction(async (tx) => {
    const [last] = await tx.select({ position: blocks.position }).from(blocks).where(eq(blocks.userId, user.id)).orderBy(blocks.position);
    const [block] = await tx.insert(blocks).values({
      userId: user.id, type: "group_order", position: (last?.position ?? 0) - 1, status: "live", title: draft.title,
      config: { description: draft.description }, priceMinor: draft.unitPrice, currency: "ckb",
    }).returning({ id: blocks.id });
    if (!block) throw new Error("block insert returned nothing");
    const [campaign] = await tx.insert(campaigns).values({
      blockId: block.id, kind: "group_order", targetCount: draft.target, unitPriceMinor: draft.unitPrice, deadlineAt: new Date(draft.deadlineMs),
      status: "open", oraclePubkey, creatorPledgeKey: body.creatorPledgeKey as string,
    }).returning({ id: campaigns.id, deadlineAt: campaigns.deadlineAt });
    if (!campaign) throw new Error("campaign insert returned nothing");
    // The statement the oracle will sign if, and only if, this order fills.
    const nonce = await oracle.precommit({ campaign_id: campaign.id, target: draft.target, deadline_ms: campaign.deadlineAt.getTime() });
    await tx.update(campaigns).set({ oracleNonce: nonce }).where(eq(campaigns.id, campaign.id));
    return { id: campaign.id, blockId: block.id };
  }).catch((e: unknown) => { log.error("campaign_create_failed", { error: String(e) }); return null; });
  if (!created) return jsonError(502, "The order could not be started. Nothing was published; try again.");
  return Response.json(created, { status: 201 });
}
