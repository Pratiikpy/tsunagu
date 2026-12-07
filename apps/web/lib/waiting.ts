import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { assetOf, type AssetId } from "@tsunagu/core";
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
}

/**
 * "Going back soon" for money waiting at the hub (C_Expiring): its last 2 hours, or its last quarter
 * when the hub's whole window is shorter than 8 hours (a 1-hour window warns at 15 minutes).
 */
export const WAITING_SOON_MS = 2 * 3_600_000;

export function goesBackSoon(w: Pick<WaitingPayment, "since" | "returnsAt">, now: number): boolean {
  if (!w.returnsAt) return false;
  const until = Date.parse(w.returnsAt);
  const window = until - Date.parse(w.since);
  return until > now && until - now <= Math.min(WAITING_SOON_MS, window / 4);
}
/** How soon is "soon" for held money that needs her to act (answer, confirm): a day to do it. */
export const HOLD_SOON_MS = 24 * 3_600_000;

/** Delivery states in which the hub no longer holds the payment for her (fiber-json-types `LspPaymentDeliveryStatus`). */
const NOT_WAITING = new Set(["failed", "succeeded", "settling_upstream"]);

/**
 * The hub's delivery record: whether it still holds the payment for her, until when, and whether
 * it is being handed to her pocket right now (in flight: its deadline no longer applies).
 */
async function hubDelivery(paymentHash: string): Promise<{ stillWaiting: boolean; arriving: boolean; returnsAt: string | null }> {
  const d = (await gateway.paymentDelivery(paymentHash).catch(() => null)) as { status?: string; buffer_deadline?: string | number } | null;
  const stillWaiting = !(d?.status && NOT_WAITING.has(d.status));
  const arriving = d?.status === "in_flight";
  if (arriving || d?.buffer_deadline === undefined) return { stillWaiting, arriving, returnsAt: null };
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
    id: paymentRequests.id, hash: paymentRequests.paymentHash, purpose: paymentRequests.purpose, amount: paymentRequests.assetAmount,
    assetId: paymentRequests.assetId, since: paymentRequests.createdAt, handle: users.handle, name: users.displayName, note: messages.body,
  }).from(paymentRequests)
    .leftJoin(users, eq(paymentRequests.payerUserId, users.id))
    .leftJoin(messages, eq(messages.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "waiting")))
    .orderBy(asc(paymentRequests.createdAt));
  const out: WaitingPayment[] = [];
  for (const r of rows) {
    const delivery = await hubDelivery(r.hash);
    // The hub no longer holds it for her (delivered, or given up): read it again, so the record catches up.
    if ((opts.reconcile || !delivery.stillWaiting) && (await payments.reconcile(r.id).catch(() => "waiting")) !== "waiting") continue;
    if (!delivery.stillWaiting) continue;
    out.push({
      id: r.id, from: r.name || r.handle || "Someone", purpose: r.purpose, note: r.note, amount: r.amount.toString(), assetId: assetOf(r.assetId),
      since: r.since.toISOString(), returnsAt: delivery.returnsAt, arriving: delivery.arriving,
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
