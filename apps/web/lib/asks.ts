import "server-only";
import { and, asc, eq, gt, inArray, isNotNull, isNull } from "drizzle-orm";
import { asks, blocks, campaigns, users } from "@tsunagu/db";
import { db, payments } from "./server";

export interface AskView {
  id: string;
  campaignId: string;
  /** The asker's payment request, once their hold has been started. */
  paymentRequestId: string | null;
  question: string;
  answer: string | null;
  askedAt: string;
  answeredAt: string | null;
  deadline: string;
  price: string;
  /** asked: being held; answered: paid; refunded: no answer in time or closed; waiting: money on its way. */
  state: "waiting" | "held" | "answered" | "refunded";
  askerId: string | null;
  askerName: string;
  creatorId: string;
  creatorHandle: string;
  creatorName: string;
}

/** One question, its money state recomputed from hub reads. */
export async function askView(id: string): Promise<AskView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db.select({ a: asks, c: campaigns, creatorId: blocks.userId }).from(asks)
    .innerJoin(campaigns, eq(asks.campaignId, campaigns.id)).innerJoin(blocks, eq(asks.blockId, blocks.id)).where(eq(asks.id, id));
  if (!row) return null;
  const status = (await payments.reconcileCampaign(row.c.id).catch(() => row.c.status)) ?? row.c.status;
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, row.creatorId));
  const [asker] = row.a.payerUserId ? await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, row.a.payerUserId)) : [];
  const state = status === "complete" ? "answered" : status === "refunded" || status === "closing" ? "refunded" : status === "filled" || status === "settling" || status === "partial" ? "held" : "waiting";
  return {
    id: row.a.id, campaignId: row.c.id, paymentRequestId: row.a.paymentRequestId, question: row.a.question, answer: row.a.answer, askedAt: row.a.createdAt.toISOString(),
    answeredAt: row.a.answeredAt?.toISOString() ?? null, deadline: row.a.answerDeadlineAt.toISOString(), price: (row.c.unitPriceMinor ?? 0n).toString(), state,
    askerId: row.a.payerUserId, askerName: asker?.name || asker?.handle || "Someone",
    creatorId: row.creatorId, creatorHandle: creator?.handle ?? "", creatorName: creator?.name || creator?.handle || "",
  };
}

/**
 * Questions a creator still has to answer, soonest deadline first. A question whose money is
 * still on its way (she was away when it was asked) is listed too: opening it to answer is what
 * lets her pocket receive the money.
 */
export async function openAsksFor(creatorId: string): Promise<Array<{ id: string; question: string; deadline: string; price: string; waiting: boolean }>> {
  const rows = await db.select({ id: asks.id, question: asks.question, deadline: asks.answerDeadlineAt, price: campaigns.unitPriceMinor, campaignId: campaigns.id }).from(asks)
    .innerJoin(campaigns, eq(asks.campaignId, campaigns.id)).innerJoin(blocks, eq(asks.blockId, blocks.id))
    .where(and(eq(blocks.userId, creatorId), isNotNull(asks.paymentRequestId), isNull(asks.answeredAt), inArray(campaigns.status, ["open", "filled", "settling"]), gt(asks.answerDeadlineAt, new Date())))
    .orderBy(asc(asks.answerDeadlineAt));
  const out = [];
  for (const r of rows) {
    const status = await payments.reconcileCampaign(r.campaignId).catch(() => null);
    if (status === "filled" || status === "settling" || status === "open") {
      out.push({ id: r.id, question: r.question, deadline: r.deadline.toISOString(), price: (r.price ?? 0n).toString(), waiting: status === "open" });
    }
  }
  return out;
}
