import { assetOf, formatAmount, notifyDecision, notifyPrefsFromJson, RENEW_OPENS_MS } from "@tsunagu/core";
import { asks, blocks, campaigns, memberships, messages, notificationLog, paymentRequests, pushSubscriptions, users, type schema } from "@tsunagu/db";
import { aliasedTable, and, between, count, eq, gt, gte, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { generateRequestDetails } from "web-push";

/** Consecutive failed sends after which a push subscription is dropped. */
export const MAX_PUSH_FAILURES = 10;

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

export type NotificationKind = "payment.waiting" | "request.new" | "request.delivered" | "membership.renew" | "order.filled" | "order.closing" | "supporters.daily" | "test";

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
 * The real sender: web-push builds the signed (VAPID) and encrypted (aes128gcm) request, and it is
 * sent with fetch. A refusal rejects with the push service's status code (404/410 mean gone).
 */
export function webPushSender(vapid: { subject: string; publicKey: string; privateKey: string }, timeoutMs = 10_000): Sender {
  return async (subscription, payload, options) => {
    const d = generateRequestDetails({ endpoint: subscription.endpoint, keys: { ...subscription.keys } }, payload, { ...options, vapidDetails: vapid });
    const res = await fetch(d.endpoint, { method: d.method, headers: d.headers as Record<string, string>, body: d.body ? new Uint8Array(d.body) : null, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
    if (!res.ok) throw Object.assign(new Error(`push service answered ${res.status}`), { statusCode: res.status, body: await res.text().catch(() => "") });
    return res.status;
  };
}

/** Events older than this are never notified (a new deployment does not replay history). */
// 9 hours: long enough that a push held through quiet hours (up to 8 h) is still found in the morning.
export const NOTIFY_LOOKBACK_MS = 9 * 3_600_000;
const KIND_WORD: Record<string, string> = { question: "question", commission: "commission", booking: "booking" };

/** Group orders and goals closing within this long get a reminder. */
const CLOSING_SOON_MS = 24 * 3_600_000;
const DAY_MS = 24 * 3_600_000;

const nameOf = (u: { handle: string | null; displayName: string | null } | null | undefined) => u?.displayName || u?.handle || "Someone";
const shortDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Everything that should be notified now (before deduplication). */
export async function dueNotifications(db: Db, now: Date): Promise<Due[]> {
  const since = new Date(now.getTime() - NOTIFY_LOOKBACK_MS);
  const payer = aliasedTable(users, "payer");
  const creator = aliasedTable(users, "creator");
  const out: Due[] = [];

  // A payment came while the payee was away: it waits for them, and goes back if they don't open.
  const waiting = await db.select({ id: paymentRequests.id, payeeUserId: paymentRequests.payeeUserId, amount: paymentRequests.assetAmount, asset: paymentRequests.assetId, fee: paymentRequests.platformFee, handle: payer.handle, displayName: payer.displayName })
    .from(paymentRequests).leftJoin(payer, eq(payer.id, paymentRequests.payerUserId))
    .where(and(eq(paymentRequests.status, "waiting"), eq(paymentRequests.kind, "instant"), gt(paymentRequests.updatedAt, since)));
  for (const w of waiting) {
    out.push({
      userId: w.payeeUserId, kind: "payment.waiting", subject: w.id,
      message: { title: `${nameOf(w)} sent you ${formatAmount(w.amount, assetOf(w.asset))}`, body: "It's waiting for you. Open Tsunagu to accept it before it goes back.", url: "/money/waiting", tag: "waiting" },
    });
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

  // A group order or goal closes within a day and hasn't filled yet.
  const closing = await db.select({ id: campaigns.id, creatorId: blocks.userId, title: blocks.title, deadline: campaigns.deadlineAt })
    .from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(eq(campaigns.status, "open"), inArray(campaigns.kind, ["group_order", "goal"]), between(campaigns.deadlineAt, now, new Date(now.getTime() + CLOSING_SOON_MS))));
  for (const c of closing) {
    const hours = Math.max(1, Math.round((c.deadline.getTime() - now.getTime()) / 3_600_000));
    out.push({
      userId: c.creatorId, kind: "order.closing", subject: `${c.id}:closing`,
      message: { title: `${c.title} closes in ${hours} h`, body: "If it doesn't fill by then, everyone's money goes back by itself.", url: `/home/orders/${c.id}`, tag: `order-${c.id}` },
    });
  }

  // Once a day: how many supporters left a note yesterday (UTC day).
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const yesterday = new Date(dayStart.getTime() - DAY_MS);
  const notes = await db.select({ creatorId: paymentRequests.payeeUserId, n: count() })
    .from(messages).innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.status, "paid"), eq(messages.public, true), gte(paymentRequests.updatedAt, yesterday), lt(paymentRequests.updatedAt, dayStart)))
    .groupBy(paymentRequests.payeeUserId);
  for (const s of notes) {
    const n = Number(s.n);
    if (n === 0) continue;
    out.push({
      userId: s.creatorId, kind: "supporters.daily", subject: yesterday.toISOString().slice(0, 10),
      message: { title: `${n} ${n === 1 ? "supporter" : "supporters"} left you a note yesterday`, body: "See them on your thank-you wall.", url: "/home", tag: "supporters" },
    });
  }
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

/** Send one message to every subscription a person has; returns how many took it. */
export async function deliver(db: Db, send: Sender, userId: string, message: PushMessage, onError?: (error: unknown) => void): Promise<number> {
  const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  let ok = 0;
  for (const s of subs) {
    try {
      const topic = message.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
      await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(message), {
        TTL: 24 * 3600, urgency: message.tag === "waiting" ? "high" : "normal", ...(topic ? { topic } : {}),
      });
      ok++;
      await db.update(pushSubscriptions).set({ lastSuccessAt: new Date(), failures: 0 }).where(eq(pushSubscriptions.id, s.id));
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status !== 404 && status !== 410) onError?.(e);
      if (status === 404 || status === 410) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
      // A subscription that keeps failing (the browser's push service unreachable) is retired after
      // MAX_PUSH_FAILURES in a row, so a dead endpoint isn't retried on every notification forever.
      else if (s.failures + 1 >= MAX_PUSH_FAILURES) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
      else await db.update(pushSubscriptions).set({ failures: s.failures + 1 }).where(eq(pushSubscriptions.id, s.id));
    }
  }
  return ok;
}

/** Claim and send everything due now. Returns how many notifications were sent to at least one device. */
export async function runNotifications(db: Db, send: Sender, now = new Date(), onError?: (error: unknown) => void): Promise<{ due: number; sent: number }> {
  const due = await dueNotifications(db, now);
  // Each person's preferences decide: send now, hold for quiet hours (a later run), or not at all.
  const ids = [...new Set(due.map((d) => d.userId))];
  const prefRows = ids.length ? await db.select({ id: users.id, prefs: users.notifyPrefs }).from(users).where(inArray(users.id, ids)) : [];
  const prefsOf = new Map(prefRows.map((r) => [r.id, notifyPrefsFromJson(r.prefs)]));
  let sent = 0;
  for (const d of due) {
    const decision = notifyDecision(prefsOf.get(d.userId) ?? notifyPrefsFromJson(null), d.kind, now);
    if (decision !== "send") continue;
    const [claimed] = await db.insert(notificationLog).values({ userId: d.userId, kind: d.kind, subject: d.subject })
      .onConflictDoNothing().returning({ id: notificationLog.id });
    if (!claimed) continue;
    const n = await deliver(db, send, d.userId, d.message, onError);
    await db.update(notificationLog).set({ delivered: n }).where(eq(notificationLog.id, claimed.id));
    if (n > 0) sent++;
  }
  return { due: due.length, sent };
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
