/** Validation and protocol limits (LLD §9), each traced to the test that set it. */

export type Check = { readonly ok: true } | { readonly ok: false; readonly field: string; readonly reason: string };
const ok: Check = { ok: true };
const fail = (field: string, reason: string): Check => ({ ok: false, field, reason });

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const RESERVED_HANDLES = new Set([
  "admin", "api", "app", "about", "help", "login", "logout", "settings", "pocket", "pay", "receipt",
  "receipts", "support", "terms", "privacy", "tsunagu", "www", "static", "assets", "new", "explore",
  // App routes that share the root with public pages.
  "start", "signin", "home", "r", "p", "_next", "favicon_ico",
]);

export function validateHandle(handle: string): Check {
  if (!/^[a-z0-9_]{3,30}$/.test(handle)) {
    return fail("handle", "3 to 30 characters: lowercase letters, digits and underscores");
  }
  return RESERVED_HANDLES.has(handle) ? fail("handle", "This name is reserved") : ok;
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
  if (!Number.isInteger(o.target) || o.target < 2 || o.target > 500) {
    return fail("target", "Between 2 and 500 people");
  }
  const ahead = o.deadlineMs - o.nowMs;
  if (ahead < HOUR || ahead > 13 * DAY) {
    return fail("deadline", "Between 1 hour and 13 days from now");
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

export function validateSplit(recipients: ReadonlyArray<{ readonly bp: number }>): Check {
  if (recipients.length < 1 || recipients.length > 10) {
    return fail("recipients", "Between 1 and 10 people");
  }
  if (recipients.some((r) => !Number.isInteger(r.bp) || r.bp < 0 || r.bp > 10_000)) {
    return fail("recipients", "Each share is a whole number of basis points");
  }
  const total = recipients.reduce((t, r) => t + r.bp, 0);
  return total === 10_000 ? ok : fail("recipients", "Shares must add up to 100%");
}

export function validateMessage(message: string): Check {
  return [...message].length <= 280 ? ok : fail("message", "At most 280 characters");
}

export type LockTimeInput = { readonly kind: "instant"; readonly nowMs: number } | { readonly kind: "hold"; readonly nowMs: number; readonly deadlineMs: number };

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
    return { payerTlcExpiryLimitMs: 3 * DAY, payeeMaxTlcExpiryMs: input.nowMs + 7 * DAY };
  }
  return { payerTlcExpiryLimitMs: input.deadlineMs - input.nowMs + DAY, payeeMaxTlcExpiryMs: input.deadlineMs + 2 * DAY };
}
