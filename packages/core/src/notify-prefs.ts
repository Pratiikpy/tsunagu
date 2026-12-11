/**
 * What a person wants to be told (Settings → Notifications, design C_Notifications). Every kind of
 * push belongs to one group the person can turn off; quiet hours hold non-urgent pushes until morning
 * in their own time zone, except money waiting for them, which goes back to the sender if they don't
 * open the app in time.
 */
export const NOTIFY_GROUPS = ["waiting", "sales", "filled", "deadlines", "requests", "supporters", "yours"] as const;
export type NotifyGroup = (typeof NOTIFY_GROUPS)[number];

/** Which group each kind of notification belongs to. */
export const NOTIFY_KIND_GROUP: Readonly<Record<string, NotifyGroup>> = {
  "payment.waiting": "waiting",
  "payment.expiring": "waiting",
  "sale.new": "sales",
  "order.filled": "filled",
  "order.closing": "deadlines",
  "request.closing": "deadlines",
  "request.new": "requests",
  "supporters.daily": "supporters",
  "request.delivered": "yours",
  "membership.renew": "yours",
  // Fans would be turned away (LLD §7): the pocket is out of payment slots, or can't take an order's money.
  "pocket.pool_low": "sales",
  "order.room_short": "deadlines",
  // An order closed without going ahead: the creator's pocket gives held money back (ADR-202).
  "order.release": "deadlines",
  "order.returning": "yours",
  // A payer's own money (ADR-194): an order they joined took or returned it, a request was declined,
  // a shop order was sent, a club month ended, a refund arrived.
  "order.charged": "yours",
  "order.returned": "yours",
  "request.declined": "yours",
  "shop.sent": "yours",
  "order.shipped": "yours",
  "membership.ended": "yours",
  "refund.arrived": "yours",
};

export interface NotifyPrefs {
  /** Groups turned off. */
  readonly off: readonly NotifyGroup[];
  /** Hold pushes from 23:00 to 07:00 in `timeZone`. */
  readonly quietHours: boolean;
  /** IANA time zone from the person's browser, e.g. "Asia/Manila", saved when they sign up or sign in. */
  readonly timeZone: string;
}

/** The time zone a person saved, or null when none was ever saved (quiet hours then fall back to UTC). */
export function savedTimeZone(raw: unknown): string | null {
  const tz = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).timeZone : undefined;
  return typeof tz === "string" && validTimeZone(tz) ? tz : null;
}

/**
 * "Going back soon" for money waiting at the hub for an away payee (C_Expiring): its last 2 hours,
 * or its last quarter when the hub's whole window is shorter than 8 hours (a 1-hour window warns at
 * 15 minutes). Shared by the screens and the push, so both warn at the same moment.
 */
export const WAITING_SOON_MS = 2 * 3_600_000;

export function goesBackSoon(w: { since: string; returnsAt: string | null }, now: number): boolean {
  if (!w.returnsAt) return false;
  const until = Date.parse(w.returnsAt);
  const window = until - Date.parse(w.since);
  return until > now && until - now <= Math.min(WAITING_SOON_MS, window / 4);
}

/** How soon is "soon" for held money that needs the creator to act (answer, confirm): a day to do it. */
export const HOLD_SOON_MS = 24 * 3_600_000;

export const DEFAULT_NOTIFY_PREFS: NotifyPrefs = { off: [], quietHours: true, timeZone: "UTC" };
const QUIET_FROM = 23;
const QUIET_UNTIL = 7;

export function notifyPrefsFromJson(raw: unknown): NotifyPrefs {
  if (typeof raw !== "object" || raw === null) return DEFAULT_NOTIFY_PREFS;
  const r = raw as Record<string, unknown>;
  const off = Array.isArray(r.off) ? r.off.filter((g): g is NotifyGroup => (NOTIFY_GROUPS as readonly string[]).includes(g as string)) : [];
  const timeZone = typeof r.timeZone === "string" && validTimeZone(r.timeZone) ? r.timeZone : "UTC";
  return { off: [...new Set(off)], quietHours: r.quietHours !== false, timeZone };
}

export function validTimeZone(tz: string): boolean {
  if (tz.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

/** The local hour (0–23) at `now` in `timeZone`. */
export function localHour(now: Date, timeZone: string): number {
  const h = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now);
  return Number(h) % 24;
}

/**
 * send: push it now; later: quiet hours, try again on a later run; skip: the person turned this off.
 * Unknown kinds are sent (a new kind must never be silently dropped).
 */
export function notifyDecision(prefs: NotifyPrefs, kind: string, now: Date): "send" | "later" | "skip" {
  const group = NOTIFY_KIND_GROUP[kind];
  if (group && prefs.off.includes(group)) return "skip";
  // Money waiting still comes through in quiet hours: it goes back to the sender if not accepted.
  if (prefs.quietHours && group !== "waiting") {
    const h = localHour(now, prefs.timeZone);
    if (h >= QUIET_FROM || h < QUIET_UNTIL) return "later";
  }
  return "send";
}
