import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { assetOf, HOLD_SOON_MS, type AssetId } from "@tsunagu/core";
import { messages, paymentRequests, users } from "@tsunagu/db";
import { openAsksFor } from "./asks";
import { campaignView, liveCampaignIds, type CampaignView } from "./campaigns";
import { db, gateway, payments } from "./server";

/**
 * A payment that reached the hub while the creator was away (status `waiting`). The hub keeps it
 * for her until its buffer deadline, then returns it to the sender (T-16). Opening her pocket
 * accepts it: her pocket wakes on the hub and signs it in.
 */
export interface WaitingPayment {
  id: string;
  from: string;
  purpose: string;
  /** The sender's note, if they left one. */
  note: string | null;
  /** What lands in her pocket (the fee is already off). */
  amount: string;
  assetId: AssetId;
  /** When it was sent: the start of its waiting window. */
  since: string;
  /** The hub's own deadline for it, or null when the hub didn't say (never guessed). */
  returnsAt: string | null;
  /** The hub is handing it to her pocket right now. */
  arriving: boolean;
  /**
   * A group order, goal or question: accepting it only holds it until the order fills or she
   * delivers; it is charged then, or goes back (QA area D, M-1).
   */
  hold: boolean;
}

/** The going-back-soon windows live in @tsunagu/core, so the screens and the push warn at the same moment. */
export { goesBackSoon, HOLD_SOON_MS, WAITING_SOON_MS } from "@tsunagu/core";

/** Delivery states in which the hub no longer holds the payment for her (fiber-json-types `LspPaymentDeliveryStatus`). */
const NOT_WAITING = new Set(["failed", "succeeded", "settling_upstream"]);

/**
 * The hub's delivery record: whether it still holds the payment for her, until when, and whether
 * it is being handed to her pocket right now (in flight: its deadline no longer applies).
 */
async function hubDelivery(paymentHash: string, payerExpiry: Date | null): Promise<{ stillWaiting: boolean; arriving: boolean; returnsAt: string | null }> {
  const d = (await gateway.paymentDelivery(paymentHash).catch(() => null)) as { status?: string; buffer_deadline?: string | number } | null;
  const stillWaiting = !(d?.status && NOT_WAITING.has(d.status));
  const arriving = d?.status === "in_flight";
  // Handed to her runtime while her pocket was away: the hub's deadline no longer applies, and it
  // goes back only when the sender's own payment expires (read by the reconciler, QA area C finding 1).
  if (arriving) return { stillWaiting, arriving, returnsAt: payerExpiry ? payerExpiry.toISOString() : null };
  if (d?.buffer_deadline === undefined) return { stillWaiting, arriving, returnsAt: null };
  const ms = Number(BigInt(d.buffer_deadline));
  return { stillWaiting, arriving, returnsAt: Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null };
}

/**
 * Every payment waiting for this creator, soonest to go back first. With `reconcile`, each is read
 * from the hub first, so one that already landed or went back is not listed (the accept screen does
 * this; summaries elsewhere use the reconciler's last read).
 */
export async function waitingFor(creatorId: string, opts: { reconcile: boolean }): Promise<WaitingPayment[]> {
  const rows = await db.select({
    id: paymentRequests.id, hash: paymentRequests.paymentHash, purpose: paymentRequests.purpose, kind: paymentRequests.kind, amount: paymentRequests.assetAmount,
    assetId: paymentRequests.assetId, since: paymentRequests.createdAt, payerExpiry: paymentRequests.lockExpiresAt, handle: users.handle, name: users.displayName, note: messages.body,
  }).from(paymentRequests)
    .leftJoin(users, eq(paymentRequests.payerUserId, users.id))
    .leftJoin(messages, eq(messages.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "waiting")))
    .orderBy(asc(paymentRequests.createdAt));
  const out: WaitingPayment[] = [];
  for (const r of rows) {
    let delivery = await hubDelivery(r.hash, r.payerExpiry);
    // Handed over, but the sender's expiry not read yet: the reconciler reads it from the sender's
    // pocket, so read it now rather than show no time at all (QA area D, M-1).
    if (delivery.arriving && !r.payerExpiry) {
      await payments.reconcile(r.id).catch(() => null);
      const [again] = await db.select({ e: paymentRequests.lockExpiresAt }).from(paymentRequests).where(eq(paymentRequests.id, r.id));
      if (again?.e) delivery = { ...delivery, returnsAt: again.e.toISOString() };
    }
    // The hub no longer holds it for her (delivered, or given up): read it again, so the record catches up.
    if ((opts.reconcile || !delivery.stillWaiting) && (await payments.reconcile(r.id).catch(() => "waiting")) !== "waiting") continue;
    if (!delivery.stillWaiting) continue;
    out.push({
      id: r.id, from: r.name || r.handle || "Someone", purpose: r.purpose, note: r.note, amount: r.amount.toString(), assetId: assetOf(r.assetId),
      since: r.since.toISOString(), returnsAt: delivery.returnsAt, arriving: delivery.arriving, hold: r.kind === "hold",
    });
  }
  return out.sort((a, b) => (a.returnsAt && b.returnsAt ? Date.parse(a.returnsAt) - Date.parse(b.returnsAt) : a.returnsAt ? -1 : b.returnsAt ? 1 : 0));
}

/** Held money that goes back unless she acts soon: a question to answer, a full order to confirm. */
export interface HoldToKeep { key: string; title: string; action: string; href: string; amount: string; assetId: AssetId; deadline: string }

/** What a page already read (its open requests, its live orders), so the hub is not asked twice. */
export interface AlreadyRead { asks?: Awaited<ReturnType<typeof openAsksFor>>; orders?: CampaignView[] }

export async function holdsToKeep(creatorId: string, now = Date.now(), read: AlreadyRead = {}): Promise<HoldToKeep[]> {
  const [asks, orders] = await Promise.all([
    read.asks ?? openAsksFor(creatorId),
    read.orders ?? liveCampaignIds(creatorId).then((ids) => Promise.all(ids.map((id) => campaignView(id)))).then((vs) => vs.filter((v): v is CampaignView => v !== null)),
  ]);
  const out: HoldToKeep[] = [];
  for (const q of asks) {
    if (q.waiting || Date.parse(q.deadline) - now > HOLD_SOON_MS) continue;
    const verb = q.kind === "booking" ? "Mark the session done" : q.kind === "commission" ? "Deliver" : "Answer";
    out.push({ key: `ask-${q.id}`, title: q.kind === "booking" ? "A booking" : q.kind === "commission" ? "A commission" : "A question", action: verb, href: `/asks/${q.id}`,
      amount: q.price, assetId: q.assetId, deadline: q.deadline });
  }
  for (const v of orders) {
    if (v.kind === "ask" || v.status !== "filled" || Date.parse(v.deadline) - now > HOLD_SOON_MS || Date.parse(v.deadline) <= now) continue;
    out.push({ key: `order-${v.id}`, title: v.title, action: "Confirm", href: `/home/orders/${v.id}`, amount: v.heldAmount, assetId: v.assetId, deadline: v.deadline });
  }
  return out.sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline));
}
