import { and, count, eq, inArray } from "drizzle-orm";
import { validateQuestion } from "@tsunagu/core";
import { asks, campaigns, users } from "@tsunagu/db";
import { listAskBlocks } from "@/lib/blocks";
import { activePocket } from "@/lib/payments";
import { db, jsonError, log, oracle, requireUser } from "@/lib/server";

const DAY_MS = 86_400_000;

/**
 * Ask a creator a question (design board F_Ask). Each question gets its own one-person hold: the
 * oracle pre-commits for it now, and signs only once the creator has posted an answer. The asker
 * then joins that hold through the usual join call, so their secret never leaves their device.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { handle?: unknown; blockId?: unknown; question?: unknown } | null;
  if (typeof body?.handle !== "string" || typeof body.blockId !== "string" || typeof body.question !== "string") return jsonError(400, "Missing question");
  const check = validateQuestion(body.question);
  if (!check.ok) return jsonError(400, check.reason);
  const [creator] = await db.select({ id: users.id, name: users.displayName, handle: users.handle }).from(users).where(eq(users.handle, body.handle));
  if (!creator) return jsonError(404, "No one has this link");
  if (creator.id === user.id) return jsonError(400, "You can't ask yourself");
  const block = (await listAskBlocks(creator.id, { liveOnly: true })).find((b) => b.id === body.blockId);
  if (!block) return jsonError(404, "This isn't taking questions right now");
  if (!(await activePocket(creator.id))?.tokenCiphertext) return jsonError(409, `${creator.name || creator.handle} hasn't set up their pocket yet`);
  // Only so many questions wait at once; the rest wait for a free spot.
  const [open] = await db.select({ n: count() }).from(asks).innerJoin(campaigns, eq(asks.campaignId, campaigns.id))
    .where(and(eq(asks.blockId, block.id), inArray(campaigns.status, ["open", "filled", "settling"])));
  if ((open?.n ?? 0) >= block.config.maxOpen) return jsonError(409, `${creator.name || creator.handle} has ${block.config.maxOpen} questions open. Try again soon.`);

  const deadline = new Date(Date.now() + block.config.daysToAnswer * DAY_MS);
  try {
    const oraclePubkey = await oracle.pubkey();
    const created = await db.transaction(async (tx) => {
      const [c] = await tx.insert(campaigns).values({
        blockId: block.id, kind: "ask", unitPriceMinor: block.config.price, deadlineAt: deadline, status: "open",
        oraclePubkey, creatorPledgeKey: block.config.creatorPledgeKey,
      }).returning({ id: campaigns.id });
      if (!c) throw new Error("campaign insert returned nothing");
      const nonce = await oracle.precommit({ campaign_id: c.id, target: 1, deadline_ms: deadline.getTime() });
      await tx.update(campaigns).set({ oracleNonce: nonce }).where(eq(campaigns.id, c.id));
      const [a] = await tx.insert(asks).values({ blockId: block.id, payerUserId: user.id, campaignId: c.id, question: body.question as string, answerDeadlineAt: deadline, status: "open" })
        .returning({ id: asks.id });
      return { campaignId: c.id, askId: a?.id };
    });
    return Response.json(created, { status: 201 });
  } catch (e) {
    log.error("ask_create_failed", { error: String(e) });
    return jsonError(502, "Your question couldn't be started. Nothing was taken; try again.");
  }
}
