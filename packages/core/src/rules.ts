/** Validation and protocol limits (LLD §9), each traced to the test that set it. */
import { APP_ROUTE_SEGMENTS } from "./app-routes.js";

export type Check = { readonly ok: true } | { readonly ok: false; readonly field: string; readonly reason: string };
const ok: Check = { ok: true };
const fail = (field: string, reason: string): Check => ({ ok: false, field, reason });

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * Names no creator may take: the app's own top-level paths (APP_ROUTE_SEGMENTS, generated from the
 * route folders, so a new route is reserved the moment it exists), plus words that would read as
 * Tsunagu itself or as a page it may add.
 */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  ...APP_ROUTE_SEGMENTS,
  "admin", "app", "about", "help", "login", "logout", "settings", "pay", "receipt", "receipts",
  "support", "terms", "privacy", "tsunagu", "www", "static", "assets", "new", "explore", "p", "_next",
  "favicon_ico", "stats", "supporters", "shop", "orders", "invoices", "split", "notifications",
]);

export function validateHandle(handle: string): Check {
  if (!/^[a-z0-9_]{3,30}$/.test(handle)) {
    return fail("handle", "3 to 30 characters: lowercase letters, digits and underscores");
  }
  // "___" (three spaces typed) passed the pattern and was claimable (QA area A, 8 Dec).
  if (!/[a-z0-9]/.test(handle)) return fail("handle", "Use at least one letter or number");
  return RESERVED_HANDLES.has(handle) ? fail("handle", "This name belongs to a Tsunagu page. Try another") : ok;
}

/**
 * What someone typed, made into a name a link can carry: lowercase, the "tsunagu/" prefix dropped,
 * spaces, dots and hyphens become underscores, anything else that a link can't hold is left out,
 * at most 30 characters. "Hana shop!" becomes "hana_shop". It may still be too short or reserved;
 * `validateHandle` says so.
 */
export function suggestHandle(typed: string): string {
  return typed.trim().toLowerCase().replace(/^(https?:\/\/)?[^/]*tsunagu[^/]*\//, "")
    .replace(/[\s.-]+/g, "_").replace(/[^a-z0-9_]/g, "").replace(/_+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30).replace(/_+$/, "");
}

/** The hub accepts 64 pending deliveries per tenant by default; we keep headroom (T-6). */
export const MAX_OPEN_HOLDS_PER_CREATOR = 60;

export interface GroupOrderInput {
  readonly target: number;
  readonly deadlineMs: number;
  readonly nowMs: number;
  readonly unitPrice: bigint;
  readonly dustLimit: bigint;
  /** The hub's side of the creator's channels, minus what open holds already use (T-13). */
  readonly freeReceivingRoom: bigint;
  /** Holds already open for this creator across all campaigns. */
  readonly openHolds: number;
}

export function validateGroupOrder(o: GroupOrderInput): Check {
  if (!Number.isInteger(o.target) || o.target < 2 || o.target > MAX_OPEN_HOLDS_PER_CREATOR) {
    return fail("target", `Between 2 and ${MAX_OPEN_HOLDS_PER_CREATOR} people`);
  }
  const ahead = o.deadlineMs - o.nowMs;
  if (ahead < HOUR || ahead > MAX_HOLD_DEADLINE_MS) {
    return fail("deadline", `Between 1 hour and ${MAX_HOLD_DAYS} days from now`);
  }
  if (o.unitPrice <= o.dustLimit) {
    return fail("unitPrice", "The price is too small to send on this asset");
  }
  if (BigInt(o.target) * o.unitPrice > o.freeReceivingRoom) {
    return fail("target", "Your pocket cannot hold that much yet. Lower the target or add receiving room");
  }
  if (o.openHolds + o.target > MAX_OPEN_HOLDS_PER_CREATOR) {
    return fail("target", `At most ${MAX_OPEN_HOLDS_PER_CREATOR} payments can wait in your pocket at once`);
  }
  return ok;
}

export function validateMessage(message: string): Check {
  return [...message].length <= 280 ? ok : fail("message", "At most 280 characters");
}

export type LockTimeInput =
  | { readonly kind: "instant"; readonly nowMs: number }
  | { readonly kind: "hold"; readonly nowMs: number; readonly deadlineMs: number; readonly finalExpiryDeltaMs?: number };

/** A hold lasts until the order's deadline plus this grace, in which the creator settles or cancels. */
export const HOLD_GRACE_MS = DAY;
/**
 * What the trampoline route adds on top of the payee's lock (Fiber graph.rs,
 * trampoline_forward_expiry_delta): per trampoline hop, 3 × DEFAULT_TLC_EXPIRY_DELTA (4 h) plus
 * MIN_TLC_EXPIRY_DELTA, plus a random reserve of up to 4 h (T-7). MIN_TLC_EXPIRY_DELTA is 2/3 of
 * an epoch: 160 minutes in a release build (4-hour epochs), about a second in a debug build. A
 * margin sized on a debug hub (18 h) fell 40 minutes short on a release hub (5 Dec), so this uses
 * the release value: 12 h + 2 h 40 min + 4 h = 18 h 40 min, rounded up to 20 h.
 */
export const TRAMPOLINE_MARGIN_MS = 20 * HOUR;
/** Fiber refuses any payment whose lock exceeds 14 days (MAX_PAYMENT_TLC_EXPIRY_LIMIT). */
export const MAX_TLC_EXPIRY_LIMIT_MS = 14 * DAY;
/** So the longest order still fits: 12 days + 1 day grace + 20 h margin is under 14 days. */
export const MAX_HOLD_DEADLINE_MS = 12 * DAY;
/** The same limit in whole days, for anything a person reads: every promise names this one number. */
export const MAX_HOLD_DAYS = MAX_HOLD_DEADLINE_MS / DAY;

/** The `final_expiry_delta` of a group order's hold invoice, created `nowMs`. */
export function holdFinalExpiryDelta(deadlineMs: number, nowMs: number): number {
  return deadlineMs - nowMs + HOLD_GRACE_MS;
}

export interface LockTimes {
  /** `tlc_expiry_limit` the payer's pocket sends with, in milliseconds. */
  readonly payerTlcExpiryLimitMs: number;
  /** `max_tlc_expiry_ms` the payee's pocket authorizes, as an absolute time. */
  readonly payeeMaxTlcExpiryMs: number;
}

/**
 * Lock times on both sides (T-7): without an explicit payer limit the hub's default (observed
 * 260 h) exceeds what the payee authorizes, and the payee's signer refuses the payment.
 */
export function lockTimes(input: LockTimeInput): LockTimes {
  if (input.kind === "instant") {
    // The payee settles an instant payment at once, so a long expiry costs it nothing; it only ties
    // up the payer's side. Payers outside Tsunagu (apps on their own Fiber nodes) pick expiries up to
    // Fiber's 14-day maximum plus a random offset, observed at 8 to 12.5 days on the dev hub, so the
    // payee accepts anything within that maximum. Tsunagu's own pockets still offer only 3 days.
    return { payerTlcExpiryLimitMs: 3 * DAY, payeeMaxTlcExpiryMs: input.nowMs + MAX_TLC_EXPIRY_LIMIT_MS + TRAMPOLINE_MARGIN_MS + DAY };
  }
  // The payer's limit must cover the invoice's own final delta plus the trampoline's additions;
  // use the invoice's exact delta when known, since it was fixed when the invoice was made.
  const finalDelta = input.finalExpiryDeltaMs ?? holdFinalExpiryDelta(input.deadlineMs, input.nowMs);
  return {
    payerTlcExpiryLimitMs: Math.min(finalDelta + TRAMPOLINE_MARGIN_MS, MAX_TLC_EXPIRY_LIMIT_MS),
    payeeMaxTlcExpiryMs: input.deadlineMs + HOLD_GRACE_MS + TRAMPOLINE_MARGIN_MS + DAY,
  };
}

/**
 * Caps on the hub's own liquidity put into pockets' token channels (audit 06, M3; ADR-121). Accounts
 * are free, so without them a crowd of throwaway accounts could tie up the hub's tokens.
 */
export const HUB_CONTRIBUTIONS_PER_ACCOUNT = 2;
/** The window the per-account cap counts over: one month. */
export const HUB_CONTRIBUTION_WINDOW_MS = 30 * 86_400_000;
/** How many token channels the hub funds in one day across everyone, unless set otherwise. */
export const DEFAULT_HUB_CONTRIBUTIONS_PER_DAY = 40;

/**
 * Whether the hub adds its tokens to one more pocket channel: the account has had fewer than
 * HUB_CONTRIBUTIONS_PER_ACCOUNT in the window (its main pocket and its helper), and the day's total
 * is under the daily cap. When it doesn't, the pocket still opens and can pay; it can't receive in
 * that token until the cap frees.
 */
export function hubContributionAllowed(f: { readonly accountRecent: number; readonly lastDay: number; readonly perDay: number }): boolean {
  return f.accountRecent < HUB_CONTRIBUTIONS_PER_ACCOUNT && f.lastDay < f.perDay;
}
