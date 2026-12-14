import { addDaysKey, assetOf, dayKeyIn, formatAmount, goesBackSoon, HOLD_SOON_MS, notifyDecision, notifyPrefsFromJson, RENEW_OPENS_MS, savedTimeZone, WAITING_SOON_MS } from "@tsunagu/core";
import { asks, blocks, campaigns, invoices, memberships, messages, notificationLog, paymentRequests, pockets, pushSubscriptions, receipts, users, workerState, type schema } from "@tsunagu/db";
import { aliasedTable, and, between, eq, gt, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { generateRequestDetails } from "web-push";
import { fanDue, recordActivity, type FanKind } from "./fan.js";
import { heldInClosedOrdersDue, poolLowDue } from "./creator.js";
import { EMAIL_KINDS, emailTransport, notificationEmail, sendEmail, verifiedEmails } from "./email.js";

export * from "./fan.js";
export * from "./creator.js";
export * from "./email.js";

/** Consecutive failed sends after which a push subscription is dropped. */
export const MAX_PUSH_FAILURES = 10;
/** A subscription that took no push for this long is retired at its next failure. */
export const STALE_SUBSCRIPTION_MS = 30 * 24 * 3_600_000;

/**
 * Web Push notifications for the moments a person must act or wants to know (PRD §3.3: the most
 * important alert is a payment waiting for the creator, which goes back if she doesn't open the app).
 *
 * The worker calls `run()` every minute. Each due notification is claimed once in notification_log
 * (unique per person, kind and subject), then sent to every browser the person turned it on in.
 * Subscriptions the push service reports gone (404, 410) are deleted, and so are ones that fail
 * MAX_PUSH_FAILURES times in a row.
 */

export type Db = NodePgDatabase<typeof schema>;

export interface PushMessage {
  readonly title: string;
  readonly body: string;
  /** Where tapping it opens, a path within Tsunagu. */
  readonly url: string;
  /** Notifications with the same tag replace each other on the device. */
  readonly tag: string;
}

export type NotificationKind = "payment.waiting" | "payment.expiring" | "sale.new" | "request.new" | "request.closing" | "request.delivered" | "membership.renew"
  | "order.filled" | "order.closing" | "supporters.daily" | "pocket.signin" | "pocket.pool_low" | "order.room_short" | "order.release" | "order.returning" | FanKind | "test";

export interface Due {
  readonly userId: string;
  readonly kind: NotificationKind;
  readonly subject: string;
  readonly message: PushMessage;
}

export interface Subscription { readonly endpoint: string; readonly keys: { readonly p256dh: string; readonly auth: string } }
/** Sends one message to one subscription; rejects with an object carrying `statusCode` on failure. */
export type Sender = (subscription: Subscription, payload: string, options: { TTL: number; urgency: "normal" | "high"; topic?: string }) => Promise<unknown>;

/**
 * Why a browser's push keys can't be used, or null when they can: `p256dh` must be an uncompressed
 * P-256 point (65 bytes, starting 0x04) and `auth` a 16-byte secret, both base64url (RFC 8291 §3).
 * The subscribe route refuses anything else, so a bad key never reaches the worker (QA area F, E3).
 */
export function subscriptionKeysProblem(keys: { readonly p256dh: string; readonly auth: string }): string | null {
  const bytes = (s: string): Buffer | null => (/^[A-Za-z0-9_-]+={0,2}$/.test(s) ? Buffer.from(s, "base64url") : null);
  const point = bytes(keys.p256dh);
  if (!point || point.length !== 65 || point[0] !== 0x04) return "p256dh is not an uncompressed P-256 public key";
  const auth = bytes(keys.auth);
  if (!auth || auth.length !== 16) return "auth is not a 16-byte secret";
  return null;
}

/**
 * The real sender: web-push builds the signed (VAPID) and encrypted (aes128gcm) request, and it is
 * sent with fetch. A refusal rejects with the push service's status code (404/410 mean gone).
 */
export function webPushSender(vapid: { subject: string; publicKey: string; privateKey: string }, timeoutMs = 10_000): Sender {
  return async (subscription, payload, options) => {
    let d: ReturnType<typeof generateRequestDetails>;
    try {
      d = generateRequestDetails({ endpoint: subscription.endpoint, keys: { ...subscription.keys } }, payload, { ...options, vapidDetails: vapid });
    } catch (e) {
      // Keys that can't encrypt anything ("p256dh value should be 65 bytes long") never will.
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { keysInvalid: subscriptionKeysProblem(subscription.keys) !== null });
    }
    const res = await fetch(d.endpoint, { method: d.method, headers: d.headers as Record<string, string>, body: d.body ? new Uint8Array(d.body) : null, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
    if (!res.ok) throw Object.assign(new Error(`push service answered ${res.status}`), { statusCode: res.status, body: await res.text().catch(() => "") });
    return res.status;
  };
}

/** A pocket whose sign-in lapses within this is reminded to open (the pocket itself renews a week ahead). */
export const SIGNIN_RENEW_AHEAD_MS = 7 * 24 * 3_600_000;

/**
 * How far back each run always looks: 9 hours, long enough that a push held through quiet hours
 * (up to 8 h) is still found in the morning. A new deployment looks no further: it never replays history.
 */
export const NOTIFY_LOOKBACK_MS = 9 * 3_600_000;
/** After an outage, a run looks back to the last run that finished, but never further than this. */
export const NOTIFY_MAX_CATCH_UP_MS = 14 * 24 * 3_600_000;
/** Margin before the watermark, for rows written while the last run was reading. */
const WATERMARK_MARGIN_MS = 5 * 60_000;
/** The `worker_state` key holding the start of the last run that finished (ADR-201). */
export const NOTIFY_WATERMARK_KEY = "notify.send";

/**
 * Where a run starts looking (audit 05, P2-13): the usual lookback, extended back to the last
 * finished run when the worker was down for longer, at most NOTIFY_MAX_CATCH_UP_MS. Nothing is sent
 * twice however far back it looks: each notification is claimed once in `notification_log`.
 */
export function notifyWindowStart(now: Date, watermark: Date | null): Date {
  const usual = now.getTime() - NOTIFY_LOOKBACK_MS;
  if (!watermark) return new Date(usual);
  const fromMark = Math.max(watermark.getTime() - WATERMARK_MARGIN_MS, now.getTime() - NOTIFY_MAX_CATCH_UP_MS);
  return new Date(Math.min(usual, fromMark));
}
const KIND_WORD: Record<string, string> = { question: "question", commission: "commission", booking: "booking" };

/** Group orders and goals closing within this long get a reminder. */
const CLOSING_SOON_MS = 24 * 3_600_000;
const DAY_MS = 24 * 3_600_000;

const nameOf = (u: { handle: string | null; displayName: string | null } | null | undefined) => u?.displayName || u?.handle || "Someone";

/** "in about 40 minutes", "in about 3 hours": a push names no clock time, so no time zone is assumed. */
function inAbout(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 90) return `in about ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `in about ${hours} hours`;
}

/** Money landing for the payee that gets a push of its own (`sale.new`). */
export const SALE_PURPOSES = ["tip", "shop_item", "unlock", "membership", "invoice", "split_payout", "settle_up"];

/**
 * A payment's two figures, as Supporters and the receipt state them: what the payer sent (the
 * request's amount plus Tsunagu's 1%) and what reached the payee (the request's amount).
 */
function figures(p: { amount: bigint; fee: bigint; asset: string }): { sent: string; reaches: string } {
  const asset = assetOf(p.asset);
  return { sent: formatAmount(p.amount + p.fee, asset), reaches: formatAmount(p.amount, asset) };
}

/**
 * The push for one sale, in the words its purpose calls for. The title names what the fan sent
 * (as Supporters and the receipt do); the body what reached her pocket after the 1% network fee
 * (QA area F, finding 7: a 5 CKB treat was pushed as "a 4.95 CKB treat").
 */
export function saleMessage(s: { id: string; purpose: string; amount: bigint; fee: bigint; asset: string; title: string | null; slug: string | null; invoiceId: string | null; invoiceTitle: string | null;
  handle: string | null; displayName: string | null }): PushMessage {
  const who = nameOf(s);
  const { sent, reaches } = figures(s);
  const landed = `${reaches} reached your pocket.`;
  const receipt = s.slug ? `/r/${s.slug}` : "/money";
  const tag = `sale-${s.id}`;
  switch (s.purpose) {
    case "tip": return { title: `${who} sent you a ${sent} treat`, body: `${landed} See it, and any note, in Tsunagu.`, url: receipt, tag };
    case "shop_item": return { title: `New order: ${s.title ?? "an item"} from ${who}`, body: `${who} paid ${sent}; ${landed} Send it, then mark it sent.`, url: "/home/shop-orders", tag };
    case "unlock": return { title: `${who} unlocked ${s.title ?? "your file"} for ${sent}`, body: landed, url: receipt, tag };
    case "membership": return { title: `${who} paid ${sent} for a month of ${s.title ?? "your club"}`, body: landed, url: receipt, tag };
    case "invoice": return { title: `${who} paid your bill${s.invoiceTitle ? `: ${s.invoiceTitle}` : ""}`, body: `${who} paid ${sent}; ${landed}`, url: s.invoiceId ? `/home/invoices/${s.invoiceId}` : receipt, tag };
    case "split_payout": return { title: `Your share arrived: ${reaches}`, body: `${who} sent your share of a sale.`, url: receipt, tag };
    case "settle_up": return { title: `${who} settled up with you`, body: `${who} sent ${sent}; ${landed}`, url: receipt, tag };
    default: return { title: `${who} paid you ${sent}`, body: landed, url: receipt, tag };
  }
}

/** What a waiting payment was for, in words: "joined Badge run", "asked you a question". */
function waitingWhat(w: { purpose: string; kind: string; title: string | null; askKind: string | null }, sent: string): string {
  switch (w.purpose) {
    case "group_order": return `held ${sent} to join ${w.title ?? "your group order"}`;
    case "goal": return `held ${sent} for ${w.title ?? "your goal"}`;
    case "ask": return `held ${sent} for ${w.askKind === "commission" ? "a commission" : w.askKind === "booking" ? "a booking" : "a question"}`;
    case "tip": return `sent you a ${sent} treat`;
    case "refund": return `is refunding you ${sent}`;
    default: return w.kind === "hold" ? `held ${sent} for ${w.title ?? "you"}` : `sent you ${sent}`;
  }
}

/**
 * The push for money that arrived while the payee was away: a payment to accept, or a fan's hold
 * (a group order place, a goal share, a question) that waits for her pocket to take it in.
 */
export function waitingMessage(w: { purpose: string; kind: string; amount: bigint; fee: bigint; asset: string; title: string | null; askKind: string | null; handle: string | null; displayName: string | null }): PushMessage {
  const { sent, reaches } = figures(w);
  const what = waitingWhat(w, sent);
  return {
    title: `${nameOf(w)} ${what} while you were away`,
    body: w.kind === "hold"
      ? `It waits for you: open Tsunagu so your pocket takes it in (${reaches} to you once it's done), or it goes back.`
      : `It waits for you: open Tsunagu to accept it (${reaches} to you), or it goes back.`,
    url: "/money/waiting", tag: "waiting",
  };
}
const shortDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Everything that should be notified now (before deduplication). */
export async function dueNotifications(db: Db, now: Date, since: Date = new Date(now.getTime() - NOTIFY_LOOKBACK_MS)): Promise<Due[]> {
  const payer = aliasedTable(users, "payer");
  const creator = aliasedTable(users, "creator");
  const out: Due[] = [];

  // Money came while the payee was away: a payment to accept, or a fan's hold (an order place, a
  // goal share, a question) handed to her runtime (ADR-50). Every kind waits for her and goes back
  // if she doesn't open Tsunagu, so every kind is pushed (QA area F, finding 2).
  const waitingFields = { id: paymentRequests.id, payeeUserId: paymentRequests.payeeUserId, purpose: paymentRequests.purpose, kind: paymentRequests.kind, amount: paymentRequests.assetAmount,
    asset: paymentRequests.assetId, fee: paymentRequests.platformFee, title: blocks.title, askKind: asks.kind, handle: payer.handle, displayName: payer.displayName };
  const waiting = await db.select(waitingFields)
    .from(paymentRequests).leftJoin(payer, eq(payer.id, paymentRequests.payerUserId)).leftJoin(blocks, eq(blocks.id, paymentRequests.blockId))
    .leftJoin(asks, eq(asks.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.status, "waiting"), gt(paymentRequests.updatedAt, since)));
  for (const w of waiting) {
    out.push({ userId: w.payeeUserId, kind: "payment.waiting", subject: w.id, message: waitingMessage(w) });
  }

  // Waiting money about to go back: the hub's own deadline for it (recorded by the reconciler from
  // the hub's delivery record) is within the window the screens warn in (C_Expiring, ADR-31). What
  // goes back is everything the fan put in.
  const expiring = await db.select({ ...waitingFields, since: paymentRequests.createdAt, returnsAt: paymentRequests.lockExpiresAt })
    .from(paymentRequests).leftJoin(payer, eq(payer.id, paymentRequests.payerUserId)).leftJoin(blocks, eq(blocks.id, paymentRequests.blockId))
    .leftJoin(asks, eq(asks.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.status, "waiting"), between(paymentRequests.lockExpiresAt, now, new Date(now.getTime() + WAITING_SOON_MS))));
  for (const w of expiring) {
    const returnsAt = w.returnsAt as Date;
    if (!goesBackSoon({ since: w.since.toISOString(), returnsAt: returnsAt.toISOString() }, now.getTime())) continue;
    out.push({
      userId: w.payeeUserId, kind: "payment.expiring", subject: w.id,
      message: { title: `${nameOf(w)}'s ${figures(w).sent} goes back ${inAbout(returnsAt.getTime() - now.getTime())}`, body: `Open Tsunagu and ${w.kind === "hold" ? "let your pocket take it in" : "accept it"} to keep it.`, url: "/money/waiting", tag: "waiting" },
    });
  }

  // Money landed for a creator: a treat, a shop order, an unlock, a club, a paid bill, a share of a
  // collaborator's sale or a friend settling up. Chapters and app requests are bought in streams,
  // one small payment at a time, so they are left to the Money screen rather than a push each.
  const sales = await db.select({ id: paymentRequests.id, payeeUserId: paymentRequests.payeeUserId, purpose: paymentRequests.purpose, amount: paymentRequests.assetAmount,
    fee: paymentRequests.platformFee, asset: paymentRequests.assetId, title: blocks.title, slug: receipts.publicSlug, invoiceId: invoices.id, invoiceTitle: invoices.title, handle: payer.handle, displayName: payer.displayName })
    .from(paymentRequests).leftJoin(payer, eq(payer.id, paymentRequests.payerUserId)).leftJoin(blocks, eq(blocks.id, paymentRequests.blockId))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id)).leftJoin(invoices, eq(invoices.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.status, "paid"), eq(paymentRequests.kind, "instant"), inArray(paymentRequests.purpose, SALE_PURPOSES), gt(paymentRequests.updatedAt, since)));
  for (const s of sales) {
    out.push({ userId: s.payeeUserId, kind: "sale.new", subject: s.id, message: saleMessage(s) });
  }

  // A new question, commission or booking was held for the creator: it needs her.
  const fresh = await db.select({ id: asks.id, kind: asks.kind, creatorId: blocks.userId, handle: payer.handle, displayName: payer.displayName })
    .from(asks).innerJoin(blocks, eq(asks.blockId, blocks.id)).innerJoin(campaigns, eq(asks.campaignId, campaigns.id))
    .leftJoin(payer, eq(payer.id, asks.payerUserId))
    .where(and(isNotNull(asks.paymentRequestId), isNull(asks.answeredAt), isNull(asks.declinedAt), inArray(campaigns.status, ["open", "filled"]), gt(asks.createdAt, since)));
  for (const a of fresh) {
    out.push({
      userId: a.creatorId, kind: "request.new", subject: a.id,
      message: { title: `New ${KIND_WORD[a.kind] ?? "request"} from ${nameOf(a)}`, body: "The money is held for you. Deliver to get paid.", url: `/asks/${a.id}`, tag: `ask-${a.id}` },
    });
  }

  // The asker's request was delivered and paid.
  const delivered = await db.select({ id: asks.id, kind: asks.kind, askerId: asks.payerUserId, handle: creator.handle, displayName: creator.displayName })
    .from(asks).innerJoin(blocks, eq(asks.blockId, blocks.id)).innerJoin(campaigns, eq(asks.campaignId, campaigns.id))
    .leftJoin(creator, eq(creator.id, blocks.userId))
    .where(and(isNotNull(asks.answeredAt), eq(campaigns.status, "complete"), gt(asks.answeredAt, since), isNotNull(asks.payerUserId)));
  for (const d of delivered) {
    const verb = d.kind === "booking" ? "marked your session done" : d.kind === "commission" ? "delivered your commission" : "answered your question";
    out.push({
      userId: d.askerId as string, kind: "request.delivered", subject: d.id,
      message: { title: `${nameOf(d)} ${verb}`, body: d.kind === "commission" ? "Open it in Tsunagu." : "See it in Tsunagu.", url: `/asks/${d.id}`, tag: `ask-${d.id}` },
    });
  }

  // A membership's renewal is open (it never renews by itself).
  const renewing = await db.select({ id: memberships.id, memberUserId: memberships.memberUserId, periodEnd: memberships.currentPeriodEnd, title: blocks.title })
    .from(memberships).innerJoin(blocks, eq(memberships.blockId, blocks.id))
    .where(and(eq(memberships.status, "active"), isNotNull(memberships.currentPeriodEnd), between(memberships.currentPeriodEnd, now, new Date(now.getTime() + RENEW_OPENS_MS))));
  for (const m of renewing) {
    const end = m.periodEnd as Date;
    out.push({
      userId: m.memberUserId, kind: "membership.renew", subject: `${m.id}:${end.toISOString()}`,
      message: { title: `${m.title}: renew by ${shortDate(end)}`, body: "Tap to keep your membership. Nothing renews by itself.", url: "/clubs", tag: `club-${m.id}` },
    });
  }
  // A group order or goal filled: the creator's pocket collects the held money when she opens it.
  const filled = await db.select({ id: campaigns.id, creatorId: blocks.userId, title: blocks.title, kind: campaigns.kind })
    .from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(eq(campaigns.status, "filled"), inArray(campaigns.kind, ["group_order", "goal"]), gt(campaigns.updatedAt, since)));
  for (const f of filled) {
    out.push({
      userId: f.creatorId, kind: "order.filled", subject: f.id,
      message: { title: `${f.title} ${f.kind === "goal" ? "reached its goal" : "filled"}!`, body: "Open Tsunagu so your pocket collects the money.", url: `/home/orders/${f.id}`, tag: `order-${f.id}` },
    });
  }

  // A group order or goal closes within a day: not filled yet, or full and still to be confirmed.
  const closing = await db.select({ id: campaigns.id, creatorId: blocks.userId, title: blocks.title, deadline: campaigns.deadlineAt, status: campaigns.status })
    .from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(inArray(campaigns.status, ["open", "filled"]), inArray(campaigns.kind, ["group_order", "goal"]), between(campaigns.deadlineAt, now, new Date(now.getTime() + CLOSING_SOON_MS))));
  for (const c of closing) {
    // Rounded down, so the push never promises more time than is left.
    const hours = Math.max(1, Math.floor((c.deadline.getTime() - now.getTime()) / 3_600_000));
    out.push({
      userId: c.creatorId, kind: "order.closing", subject: `${c.id}:closing`,
      message: c.status === "filled"
        ? { title: `${c.title} is full: confirm within ${hours} h`, body: "Confirm it to collect the money. If you don't, everyone's money goes back.", url: `/home/orders/${c.id}`, tag: `order-${c.id}` }
        : { title: `${c.title} closes in ${hours} h`, body: "If it doesn't fill by then, everyone's money goes back: your pocket returns it when you next open Tsunagu, or it is released within a few days when the holds end.", url: `/home/orders/${c.id}`, tag: `order-${c.id}` },
    });
  }

  // A held question, commission or booking still to deliver, due within a day.
  const due = await db.select({ id: asks.id, kind: asks.kind, creatorId: blocks.userId, deadline: asks.answerDeadlineAt, handle: payer.handle, displayName: payer.displayName })
    .from(asks).innerJoin(blocks, eq(asks.blockId, blocks.id)).innerJoin(campaigns, eq(asks.campaignId, campaigns.id))
    .leftJoin(payer, eq(payer.id, asks.payerUserId))
    .where(and(eq(campaigns.status, "filled"), isNull(asks.answeredAt), isNull(asks.declinedAt), between(asks.answerDeadlineAt, now, new Date(now.getTime() + HOLD_SOON_MS))));
  for (const q of due) {
    const verb = q.kind === "booking" ? "Mark it done" : q.kind === "commission" ? "Deliver it" : "Answer it";
    out.push({
      userId: q.creatorId, kind: "request.closing", subject: `${q.id}:closing`,
      message: { title: `${nameOf(q)}'s ${KIND_WORD[q.kind] ?? "request"} closes ${inAbout(q.deadline.getTime() - now.getTime())}`, body: `${verb} before then, or the money goes back.`, url: `/asks/${q.id}`, tag: `ask-${q.id}` },
    });
  }

  // A pocket's sign-in to the hub (its tenant token, 30 days) lapses within a week. Only the pocket
  // can renew it, with a fresh proof from its own key, and it does so whenever it is opened; a
  // pocket nobody opens is reminded once per token, while there is still time (audit 09 P1-6).
  const lapsing = await db.select({ id: pockets.id, userId: pockets.userId, role: pockets.role, expiresAt: pockets.tokenExpiresAt })
    .from(pockets).where(and(eq(pockets.status, "active"), between(pockets.tokenExpiresAt, now, new Date(now.getTime() + SIGNIN_RENEW_AHEAD_MS))));
  for (const p of lapsing) {
    const expiresAt = p.expiresAt as Date;
    out.push({
      userId: p.userId, kind: "pocket.signin", subject: `${p.id}:${expiresAt.toISOString()}`,
      message: {
        title: p.role === "helper" ? "Open your Tsunagu helper to keep it signed in" : "Open your pocket to keep it signed in",
        body: `Its sign-in to the network renews when you open it, and lapses ${inAbout(expiresAt.getTime() - now.getTime())} otherwise. Your money is safe either way.`,
        url: p.role === "helper" ? "/helper" : "/pocket", tag: `signin-${p.id}`,
      },
    });
  }

  // Once a day: how many supporters left a public note yesterday, "yesterday" being the creator's
  // own day in her saved zone (QA area F, finding 4). The push opens her thank-you wall (finding 13).
  // Two days back covers every zone's yesterday (UTC−12 to UTC+14).
  const recentNotes = await db.select({ creatorId: paymentRequests.payeeUserId, at: paymentRequests.updatedAt, handle: creator.handle, prefs: creator.notifyPrefs })
    .from(messages).innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id)).innerJoin(creator, eq(creator.id, paymentRequests.payeeUserId))
    .where(and(eq(paymentRequests.status, "paid"), eq(messages.public, true), gte(paymentRequests.updatedAt, new Date(now.getTime() - 2 * DAY_MS - 3_600_000)), lte(paymentRequests.updatedAt, now)));
  const perCreator = new Map<string, { handle: string | null; day: string; n: number }>();
  for (const r of recentNotes) {
    const zone = savedTimeZone(r.prefs) ?? "UTC";
    const yesterday = addDaysKey(dayKeyIn(now, zone), -1);
    if (dayKeyIn(r.at, zone) !== yesterday) continue;
    const c = perCreator.get(r.creatorId) ?? { handle: r.handle, day: yesterday, n: 0 };
    perCreator.set(r.creatorId, { ...c, n: c.n + 1 });
  }
  for (const [creatorId, s] of perCreator) {
    out.push({
      userId: creatorId, kind: "supporters.daily", subject: s.day,
      message: { title: `${s.n} ${s.n === 1 ? "supporter" : "supporters"} left you a note yesterday`, body: "See them on your thank-you wall.", url: s.handle ? `/${s.handle}/wall` : "/home/supporters", tag: "supporters" },
    });
  }
  // What happened to the money of people who paid (ADR-194).
  out.push(...(await fanDue(db, now, since)));
  out.push(...(await poolLowDue(db, now)));
  out.push(...(await heldInClosedOrdersDue(db, now)));
  return out;
}

/**
 * The VAPID subject: a contact the push services accept (https: or mailto:). VAPID_SUBJECT, else
 * the app's own origin when it is https, else (dev chain only) a local placeholder. Null otherwise:
 * notifications stay off rather than fail on every send.
 */
export function vapidSubject(env: { VAPID_SUBJECT?: string | undefined; RP_ORIGIN?: string | undefined; DEV_CHAIN?: string | undefined }): string | null {
  const ok = (s: string | undefined) => (s && /^(https:\/\/|mailto:)/.test(s) ? s : null);
  return ok(env.VAPID_SUBJECT) ?? ok(env.RP_ORIGIN) ?? (env.DEV_CHAIN === "true" ? "mailto:dev@localhost" : null);
}

/**
 * How one send failed. "gone": the push service says the subscription no longer exists (404, 410),
 * or the stored keys can't encrypt anything (a malformed p256dh): the subscription is removed.
 * "refused": the push service refused this message for good (400, 403, 413): sending it again
 * gets the same answer. "transient": anything that may pass (5xx, 429, timeouts, a network error).
 */
export type SendFailure = "gone" | "refused" | "transient";

export function classifySendFailure(error: unknown): SendFailure {
  const e = error as { statusCode?: number; keysInvalid?: boolean };
  if (e?.keysInvalid) return "gone";
  const status = e?.statusCode;
  if (status === 404 || status === 410) return "gone";
  if (status === 400 || status === 403 || status === 413) return "refused";
  return "transient";
}

export interface Delivery {
  /** Devices that took it. */
  readonly sent: number;
  /** Devices that failed for a reason that may pass. */
  readonly transient: number;
  /** Devices the person had when it was sent. */
  readonly devices: number;
}

/** Send one message to every subscription a person has, and say how each one went. */
export async function deliverDetailed(db: Db, send: Sender, userId: string, message: PushMessage, onError?: (error: unknown) => void): Promise<Delivery> {
  const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  let sent = 0;
  let transient = 0;
  for (const s of subs) {
    try {
      const topic = message.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
      await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(message), {
        TTL: 24 * 3600, urgency: message.tag === "waiting" ? "high" : "normal", ...(topic ? { topic } : {}),
      });
      sent++;
      await db.update(pushSubscriptions).set({ lastSuccessAt: new Date(), failures: 0 }).where(eq(pushSubscriptions.id, s.id));
    } catch (e) {
      const failure = classifySendFailure(e);
      if (failure === "gone") { await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id)); continue; }
      onError?.(e);
      if (failure === "transient") transient++;
      // A subscription that keeps failing (the browser's push service unreachable) is retired after
      // MAX_PUSH_FAILURES in a row, so a dead endpoint isn't retried on every notification forever.
      // One failing again that has not taken a push for a month (or never did, in a month) is
      // retired at once: the browser most likely dropped it without telling its push service. A
      // single blip on a quiet person's device only counts.
      const stale = s.failures > 0 && (s.lastSuccessAt ?? s.createdAt).getTime() < Date.now() - STALE_SUBSCRIPTION_MS;
      if (stale || s.failures + 1 >= MAX_PUSH_FAILURES) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
      else await db.update(pushSubscriptions).set({ failures: s.failures + 1 }).where(eq(pushSubscriptions.id, s.id));
    }
  }
  return { sent, transient, devices: subs.length };
}

/** Send one message to every subscription a person has; returns how many took it. */
export async function deliver(db: Db, send: Sender, userId: string, message: PushMessage, onError?: (error: unknown) => void): Promise<number> {
  return (await deliverDetailed(db, send, userId, message, onError)).sent;
}

/** Tries per notification when no device takes it for a reason that may pass (QA area F, finding 1). */
export const MAX_PUSH_ATTEMPTS = 8;

/** Wait before try `attempt + 1`: 1, 2, 4, 8, 16, then 30 minutes (about 1 h 30 min over 8 tries). */
export function retryDelayMs(attempt: number): number {
  return Math.min(2 ** Math.max(0, attempt - 1), 30) * 60_000;
}

export interface RunSummary {
  /** Notifications due now (before deduplication and preferences). */
  readonly due: number;
  /** Sent to at least one device this run. */
  readonly sent: number;
  /** No device took it yet; tried again later. */
  readonly retrying: number;
  /** Given up: every device refused it, or the tries ran out. */
  readonly failed: number;
  /** Dropped because their group is off. */
  readonly muted: number;
}

/**
 * Claim and send everything due now. A notification is claimed once per person, kind and subject
 * (notification_log). When no device takes it and at least one failed for a reason that may pass,
 * it is tried again with backoff while it is still due, up to MAX_PUSH_ATTEMPTS; a claim is retaken
 * by one worker only (the update is conditional). A notification whose group is off when it is due
 * is recorded as muted and never sent, so switching the group back on doesn't deliver a backlog.
 */
export async function runNotifications(db: Db, send: Sender, now = new Date(), onError?: (error: unknown) => void): Promise<RunSummary> {
  const [mark] = await db.select({ at: workerState.at }).from(workerState).where(eq(workerState.key, NOTIFY_WATERMARK_KEY));
  const due = await dueNotifications(db, now, notifyWindowStart(now, mark?.at ?? null));
  const summary = await dispatchNotifications(db, send, due, now, onError);
  // Only a run that got through everything moves the watermark, to the moment it started reading.
  await db.insert(workerState).values({ key: NOTIFY_WATERMARK_KEY, at: now })
    .onConflictDoUpdate({ target: workerState.key, set: { at: sql`greatest(${workerState.at}, excluded.at)` } });
  return summary;
}

/**
 * Send notifications worked out elsewhere (from the database here, or from hub reads by a worker
 * job): each is kept in the person's activity list, then sent once, by their preferences.
 */
export async function dispatchNotifications(db: Db, send: Sender, due: readonly Due[], now: Date, onError?: (error: unknown) => void): Promise<RunSummary> {
  // Every due notification is also kept in the person's activity list, sent or not (ADR-194).
  await recordActivity(db, due).catch((e: unknown) => onError?.(e));
  // Each person's preferences decide: send now, hold for quiet hours (a later run), or not at all.
  const ids = [...new Set(due.map((d) => d.userId))];
  const prefRows = ids.length ? await db.select({ id: users.id, prefs: users.notifyPrefs }).from(users).where(inArray(users.id, ids)) : [];
  const prefsOf = new Map(prefRows.map((r) => [r.id, notifyPrefsFromJson(r.prefs)]));
  let sent = 0, retrying = 0, failed = 0, muted = 0;
  // Email as well as push, for people who added and verified an address (ADR-196); off unless configured.
  const mail = emailTransport();
  const addresses = mail ? await verifiedEmails(db, ids) : new Map<string, string>();
  const origin = (process.env.RP_ORIGIN ?? "").replace(/\/+$/, "");
  for (const d of due) {
    const decision = notifyDecision(prefsOf.get(d.userId) ?? notifyPrefsFromJson(null), d.kind, now);
    if (decision === "later") continue;
    if (decision === "skip") {
      const [dropped] = await db.insert(notificationLog).values({ userId: d.userId, kind: d.kind, subject: d.subject, outcome: "muted", delivered: 0 })
        .onConflictDoNothing().returning({ id: notificationLog.id });
      if (dropped) muted++;
      continue;
    }
    const claimed = await claim(db, d, now);
    if (!claimed) continue;
    const r = await deliverDetailed(db, send, d.userId, d.message, onError);
    // Once per notification: on its first attempt only, never on a push retry.
    const to = addresses.get(d.userId);
    if (to && claimed.attempts === 1 && EMAIL_KINDS.has(d.kind)) await sendEmail(db, mail, { userId: d.userId, to, ...notificationEmail(origin, d.message) }, onError);
    const retry = r.sent === 0 && r.transient > 0 && claimed.attempts < MAX_PUSH_ATTEMPTS;
    const outcome = r.sent > 0 ? "sent" : r.devices === 0 ? "no_device" : retry ? "retry" : "failed";
    await db.update(notificationLog).set({ delivered: r.sent, outcome, retryAt: retry ? new Date(now.getTime() + retryDelayMs(claimed.attempts)) : null, updatedAt: now })
      .where(eq(notificationLog.id, claimed.id));
    if (outcome === "sent") sent++;
    else if (outcome === "retry") retrying++;
    else if (outcome === "failed") failed++;
  }
  return { due: due.length, sent, retrying, failed, muted };
}

/** Take a notification to send: a new claim, or a retry whose time has come. Null when it isn't ours to send. */
async function claim(db: Db, d: Due, now: Date): Promise<{ id: string; attempts: number } | null> {
  const [fresh] = await db.insert(notificationLog).values({ userId: d.userId, kind: d.kind, subject: d.subject, outcome: "sending", attempts: 1 })
    .onConflictDoNothing().returning({ id: notificationLog.id, attempts: notificationLog.attempts });
  if (fresh) return fresh;
  const [again] = await db.update(notificationLog).set({ outcome: "sending", attempts: sql`${notificationLog.attempts} + 1`, retryAt: null, updatedAt: now })
    .where(and(eq(notificationLog.userId, d.userId), eq(notificationLog.kind, d.kind), eq(notificationLog.subject, d.subject),
      eq(notificationLog.outcome, "retry"), lte(notificationLog.retryAt, now)))
    .returning({ id: notificationLog.id, attempts: notificationLog.attempts });
  return again ?? null;
}

/**
 * Push endpoints Tsunagu will send to. The worker POSTs to a URL the browser supplied, so only the
 * browsers' own push services are allowed (no request forgery into anything else). The dev chain
 * also allows a local endpoint, for the end-to-end test's stand-in push service.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9.-]+\.push\.apple\.com$/];

export function allowedEndpoint(endpoint: string, devChain: boolean): boolean {
  let url: URL;
  try { url = new URL(endpoint); } catch { return false; }
  if (endpoint.length > 1000) return false;
  if (devChain && url.protocol === "http:" && url.hostname === "127.0.0.1") return true;
  return url.protocol === "https:" && url.port === "" && PUSH_HOSTS.some((h) => h.test(url.hostname));
}
