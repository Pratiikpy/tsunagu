import "server-only";
import { VIEW_RECONCILE_MS } from "@tsunagu/payments";
import { and, asc, eq, gt, inArray, isNotNull, isNull } from "drizzle-orm";
import { asks, blocks, campaigns, mediaAssets, paymentRequests, users } from "@tsunagu/db";
import { assetOf, type AssetId, type RequestKind } from "@tsunagu/core";
import { db, payments } from "./server";

export interface AskView {
  id: string;
  kind: RequestKind;
  /** Booking: when the session starts. */
  slotAt: string | null;
  /** The creator said they can't do it (the money went back). */
  declined: boolean;
  /** Commission: the delivered file (encrypted); its key is readable only once paid. */
  delivery: { assetId: string; fileName: string; mime: string; bytes: number; creatorWrap: string | null } | null;
  /** The asker's held payment's hash (their pocket learns its secret once that payment succeeds). */
  paymentHash: string | null;
  /** Commission: the file key wrapped under the asker's hold secret; shown to the asker only once paid. */
  deliveryWrap: string | null;
  campaignId: string;
  /** The asker's payment request, once their hold has been started. */
  paymentRequestId: string | null;
  question: string;
  answer: string | null;
  /** The creator delivered, but the payment for it has not finished yet (the asker sees only this, not the answer). */
  deliveredUnpaid?: boolean;
  askedAt: string;
  answeredAt: string | null;
  deadline: string;
  price: string;
  /** What the price is in. */
  assetId: AssetId;
  /**
   * held: being held; answered: paid; refunded: no answer in time or closed; waiting: money on its
   * way; failed: the asker's hold never reached the creator (the hub read it as failed), so nothing
   * is held and the asker may hold it again.
   */
  state: "waiting" | "held" | "answered" | "refunded" | "failed";
  /**
   * "refunded" while the money is still on its way back: giving a hold back needs the creator's pocket
   * to sign it, so it waits for her to open Tsunagu, or for the hold's own lock time (ADR-202).
   */
  returning: boolean;
  /** While returning: the latest moment it goes back by itself, from the hub's record of the hold; null when unknown. */
  returnsBy: string | null;
  askerId: string | null;
  askerName: string;
  creatorId: string;
  creatorHandle: string;
  creatorName: string;
}

/**
 * What one side may see. The asker never gets the creator's own key wrap, and gets the file key's
 * wrap only once the request is paid (it is useless before then anyway: their secret arrives with
 * their payment's success). The answer itself is shown to the asker only once it is paid, so a
 * delivery whose payment was cut off is never read for free (QA area D, D-5); until then the asker
 * is told it was delivered and the payment is finishing.
 */
export function askViewFor(view: AskView, role: "asker" | "creator"): AskView {
  if (role === "creator") return view;
  return {
    ...view,
    delivery: view.delivery ? { ...view.delivery, creatorWrap: null } : null,
    deliveryWrap: view.state === "answered" ? view.deliveryWrap : null,
    answer: view.state === "answered" ? view.answer : null,
    answeredAt: view.state === "answered" ? view.answeredAt : null,
    deliveredUnpaid: view.state !== "answered" && view.answer !== null,
  };
}

/** One question, its money state recomputed from hub reads. */
export async function askView(id: string): Promise<AskView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db.select({ a: asks, c: campaigns, creatorId: blocks.userId, currency: blocks.currency }).from(asks)
    .innerJoin(campaigns, eq(asks.campaignId, campaigns.id)).innerJoin(blocks, eq(asks.blockId, blocks.id)).where(eq(asks.id, id));
  if (!row) return null;
  const status = (await payments.reconcileCampaign(row.c.id).catch(() => row.c.status)) ?? row.c.status;
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, row.creatorId));
  const [asker] = row.a.payerUserId ? await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, row.a.payerUserId)) : [];
  const [file] = row.a.deliveryAssetId
    ? await db.select({ id: mediaAssets.id, fileName: mediaAssets.fileName, mime: mediaAssets.mime, bytes: mediaAssets.bytes, creatorWrap: mediaAssets.creatorWrap }).from(mediaAssets).where(eq(mediaAssets.id, row.a.deliveryAssetId))
    : [];
  const [req] = row.a.paymentRequestId ? await db.select({ hash: paymentRequests.paymentHash, status: paymentRequests.status, lockExpiresAt: paymentRequests.lockExpiresAt }).from(paymentRequests).where(eq(paymentRequests.id, row.a.paymentRequestId)) : [];
  // Open with nothing on its way: the hold was never started, or the hub read it as failed.
  const nothingHeld = !req || req.status === "failed" || req.status === "expired";
  const state = status === "complete" ? "answered" : status === "refunded" || status === "closing" ? "refunded" : status === "filled" || status === "settling" || status === "partial" ? "held"
    : nothingHeld ? "failed" : "waiting";
  return {
    id: row.a.id, kind: row.a.kind as RequestKind, slotAt: row.a.slotAt?.toISOString() ?? null, declined: Boolean(row.a.declinedAt),
    delivery: file ? { assetId: file.id, fileName: file.fileName ?? "delivery", mime: file.mime ?? "application/octet-stream", bytes: file.bytes, creatorWrap: file.creatorWrap } : null,
    paymentHash: req?.hash ?? null,
    deliveryWrap: row.a.deliveryWrap, campaignId: row.c.id, paymentRequestId: row.a.paymentRequestId, question: row.a.question, answer: row.a.answer, askedAt: row.a.createdAt.toISOString(),
    answeredAt: row.a.answeredAt?.toISOString() ?? null, deadline: row.a.answerDeadlineAt.toISOString(), price: (row.c.unitPriceMinor ?? 0n).toString(), assetId: assetOf(row.currency), state,
    returning: status === "closing" && (req?.status === "held" || req?.status === "waiting"),
    returnsBy: status === "closing" && req?.lockExpiresAt ? req.lockExpiresAt.toISOString() : null,
    askerId: row.a.payerUserId, askerName: asker?.name || asker?.handle || "Someone",
    creatorId: row.creatorId, creatorHandle: creator?.handle ?? "", creatorName: creator?.name || creator?.handle || "",
  };
}

/**
 * Questions a creator still has to answer, soonest deadline first. A question whose money is
 * still on its way (she was away when it was asked) is listed too: opening it to answer is what
 * lets her pocket receive the money.
 */
export async function openAsksFor(creatorId: string): Promise<Array<{ id: string; kind: RequestKind; question: string; deadline: string; price: string; assetId: AssetId; waiting: boolean }>> {
  const rows = await db.select({ id: asks.id, kind: asks.kind, question: asks.question, deadline: asks.answerDeadlineAt, price: campaigns.unitPriceMinor, campaignId: campaigns.id, currency: blocks.currency, requestId: asks.paymentRequestId }).from(asks)
    .innerJoin(campaigns, eq(asks.campaignId, campaigns.id)).innerJoin(blocks, eq(asks.blockId, blocks.id))
    .where(and(eq(blocks.userId, creatorId), isNotNull(asks.paymentRequestId), isNull(asks.answeredAt), isNull(asks.declinedAt), inArray(campaigns.status, ["open", "filled", "settling"]), gt(asks.answerDeadlineAt, new Date())))
    .orderBy(asc(asks.answerDeadlineAt));
  const out = [];
  for (const r of rows) {
    const status = await payments.reconcileCampaign(r.campaignId, Date.now(), { maxAgeMs: VIEW_RECONCILE_MS }).catch(() => null);
    // A hold the hub read as failed never reached her: nothing waits, so there is nothing to answer.
    const [req] = status === "open" && r.requestId ? await db.select({ status: paymentRequests.status }).from(paymentRequests).where(eq(paymentRequests.id, r.requestId)) : [];
    if (req && (req.status === "failed" || req.status === "expired")) continue;
    if (status === "filled" || status === "settling" || status === "open") {
      out.push({ id: r.id, kind: r.kind as RequestKind, question: r.question, deadline: r.deadline.toISOString(), price: (r.price ?? 0n).toString(), assetId: assetOf(r.currency), waiting: status === "open" });
    }
  }
  return out;
}
