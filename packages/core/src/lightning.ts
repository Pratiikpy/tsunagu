import type { AssetId } from "./assets.js";

/**
 * Pay with Bitcoin Lightning (PLAN 10.1): the rules a Lightning checkout follows, kept apart from
 * the network calls so they can be tested exactly.
 *
 * A fan with any Lightning wallet pays a creator's pocket through Fiber's Cross-Chain Hub (CCH): the
 * creator's pocket issues a sha256 Fiber invoice in wBTC, the CCH turns it into a Lightning hold
 * invoice for the same hash (plus its fee), and when the fan pays, the CCH pays the pocket in wBTC.
 * Every failure gives the fan's Lightning payment back. Rules found on the dev chain
 * (research/cch-spike/FINDINGS.md and gate-a/FINDINGS.md, Fiber v0.11.0-rc2 `cch/actor.rs`):
 *
 * - The pocket's invoice must use sha256 (LND only knows sha256) and the CCH's wBTC script.
 * - Its final expiry delta must be under half the CCH's Bitcoin-side final CLTV (360 blocks × 10
 *   min by default, so under 30 h) and, through Tsunagu's hub as a trampoline, at most about 11 h;
 *   24 h was refused there. 8 h is used.
 * - Its expiry, still remaining when the CCH reads it, must be strictly more than the CCH's
 *   `min_outgoing_invoice_expiry_delta_seconds`. Exactly the minimum was refused.
 * - The CCH's fee is `base_fee_sats + amount × fee_rate_per_million / 10^6` (rounded down), and
 *   the fan pays amount + fee.
 */

/** The final expiry delta every Lightning request uses: 8 h, inside the ~11 h the trampoline hub allows. */
export const LIGHTNING_FINAL_EXPIRY_DELTA_MS = 8 * 3_600_000;
/** The most a Lightning request's final expiry delta may be through Tsunagu's hub (gate a: 24 h refused). */
export const LIGHTNING_MAX_FINAL_EXPIRY_DELTA_MS = 11 * 3_600_000;
/**
 * Headroom above the CCH's minimum expiry: the CCH checks what is left of the invoice's life when it
 * reads it, after Tsunagu has made the invoice and the hub has checked the route (seconds).
 */
export const LIGHTNING_EXPIRY_MARGIN_S = 60;
/** How long a Lightning request stays payable unless the operator sets another time: one hour. */
export const DEFAULT_LIGHTNING_TTL_S = 3600;
/**
 * The lock limit a creator's pocket sends a take-out to Lightning with (`send_btc`). The CCH's Fiber
 * invoice for a take-out carries a long final delta (it must outlast the Lightning side), so the
 * route through Tsunagu's hub needed 74.7 h on the dev chain, above the 3 days instant payments
 * allow. Four days covers it; her wBTC is locked that long at most if the CCH stalls, and comes back.
 */
export const LIGHTNING_TAKE_OUT_TLC_LIMIT_MS = 4 * 86_400_000;
/** A Lightning payment is at least one sat; an amount that converts to less is refused. */
export const MIN_LIGHTNING_SATS = 1n;
/** The largest Lightning payment Tsunagu asks for: 0.05 BTC, well inside one Lightning payment. */
export const MAX_LIGHTNING_SATS = 5_000_000n;

export interface LightningInvoiceTerms {
  /** Seconds the pocket's invoice (and so the fan's Lightning invoice) stays payable. */
  readonly expirySeconds: number;
  readonly finalExpiryDeltaMs: number;
}

/**
 * The expiry terms of a Lightning request, or the reason the operator's settings can't work. The
 * expiry is how long a creator can be away and still be paid: an away creator's payment waits at
 * the hub until the invoice expires, then the fan is refunded in full (gate a, run 4).
 */
export function lightningInvoiceTerms(ttlSeconds: number, cchMinExpirySeconds: number): LightningInvoiceTerms {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) throw new RangeError("The Lightning request time must be a whole number of seconds");
  if (!Number.isInteger(cchMinExpirySeconds) || cchMinExpirySeconds < 0) throw new RangeError("The CCH minimum expiry must be a whole number of seconds");
  if (ttlSeconds < cchMinExpirySeconds + LIGHTNING_EXPIRY_MARGIN_S) {
    throw new RangeError(`A Lightning request must stay payable at least ${cchMinExpirySeconds + LIGHTNING_EXPIRY_MARGIN_S} s: the CCH refuses an invoice with ${cchMinExpirySeconds} s or less left`);
  }
  return { expirySeconds: ttlSeconds, finalExpiryDeltaMs: LIGHTNING_FINAL_EXPIRY_DELTA_MS };
}

/** The CCH's fee for an amount, as Fiber computes it (rounded down, plus the base). */
export function cchFee(amountSats: bigint, baseFeeSats: bigint, feeRatePerMillion: bigint): bigint {
  if (amountSats < 0n || baseFeeSats < 0n || feeRatePerMillion < 0n) throw new RangeError("Amounts are never negative");
  return (amountSats * feeRatePerMillion) / 1_000_000n + baseFeeSats;
}

/** Dollar prices of the assets involved, from the rate source (what one CKB and one BTC cost). */
export interface UsdPrices { readonly usdPerCkb: number | null; readonly usdPerBtc: number | null }

const SCALE = 1_000_000_000_000n;
const scaled = (x: number): bigint | null => (Number.isFinite(x) && x > 0 ? BigInt(Math.round(x * Number(SCALE))) : null);

/**
 * The sats a price is worth, rounded up so the creator never receives less than her price: CKB at
 * the CKB price, RUSD as dollars (its peg), wBTC as itself. Null when a needed price is missing.
 */
export function satsFor(units: bigint, asset: AssetId, prices: UsdPrices): bigint | null {
  if (units < 0n) throw new RangeError("Amounts are never negative");
  if (asset === "wbtc") return units;
  const btc = prices.usdPerBtc === null ? null : scaled(prices.usdPerBtc);
  if (btc === null) return null;
  // units are 1e-8 of a CKB or a dollar; sats are 1e-8 of a BTC: sats = units × usdPerUnit / usdPerBtc.
  const perUnit = asset === "rusd" ? SCALE : prices.usdPerCkb === null ? null : scaled(prices.usdPerCkb);
  if (perUnit === null) return null;
  const numerator = units * perUnit;
  return (numerator + btc - 1n) / btc;
}

/** Why an amount in sats can't be asked for over Lightning, or null when it can. */
export function lightningAmountProblem(sats: bigint): string | null {
  if (sats < MIN_LIGHTNING_SATS) return "This comes to less than one sat, which Lightning can't carry. Choose a larger amount.";
  if (sats > MAX_LIGHTNING_SATS) return "This is more than one Lightning payment carries here (5,000,000 sats). Choose a smaller amount.";
  return null;
}

/**
 * The most of a Lightning payment the bridge's fee may be (ADR-112): a fifth of what the fan pays.
 * Tsunagu's promise is small fees; under this, a payment is better made from a pocket, where the
 * fee is 1%. (The visual audit found a 5 CKB treat costing 115 sats, 100 of them the bridge's.)
 */
export const LIGHTNING_MAX_FEE_SHARE = 0.2;
const SHARE_PER_MILLE = BigInt(Math.round(LIGHTNING_MAX_FEE_SHARE * 1000));

/** The fee terms the CCH node runs with (its `base_fee_sats` and `fee_rate_per_million_sats`). */
export interface CchFeeTerms { readonly baseFeeSats: bigint; readonly feeRatePerMillion: bigint }

/** Whether Lightning is offered for a payment of this many sats: the estimated fee is at most a fifth of the total. */
export function lightningFeeAcceptable(sats: bigint, terms: CchFeeTerms): boolean {
  if (sats < MIN_LIGHTNING_SATS || sats > MAX_LIGHTNING_SATS) return false;
  const fee = cchFee(sats, terms.baseFeeSats, terms.feeRatePerMillion);
  return fee * 1000n <= SHARE_PER_MILLE * (sats + fee);
}

/**
 * The smallest payment in sats that Lightning is offered for, or null when none up to the largest
 * Lightning payment is (a fee rate of a quarter or more). The rule only gets easier as the amount
 * grows (the fee rate is far below the share), so the first amount that passes is the floor.
 */
export function smallestLightningSats(terms: CchFeeTerms): bigint | null {
  if (!lightningFeeAcceptable(MAX_LIGHTNING_SATS, terms)) return null;
  let lo = MIN_LIGHTNING_SATS;
  let hi = MAX_LIGHTNING_SATS;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if (lightningFeeAcceptable(mid, terms)) hi = mid; else lo = mid + 1n;
  }
  return lo;
}

/**
 * The smallest price, in the asset's own units (1e-8 CKB or dollar, or sats), that Lightning is
 * offered for at these prices: the first price whose sats (satsFor, rounded up) reach the floor.
 * Null when a needed price is missing or no price qualifies.
 */
export function smallestLightningPrice(asset: AssetId, prices: UsdPrices, terms: CchFeeTerms): bigint | null {
  const floor = smallestLightningSats(terms);
  if (floor === null) return null;
  if (asset === "wbtc") return floor;
  const reaches = (units: bigint) => {
    const s = satsFor(units, asset, prices);
    return s !== null && s >= floor;
  };
  if (satsFor(1n, asset, prices) === null) return null;
  // Double until the price reaches the floor, then search between the last two steps.
  let hi = 1n;
  while (!reaches(hi)) {
    if (hi > 1n << 80n) return null;
    hi *= 2n;
  }
  let lo = hi / 2n + 1n;
  if (hi === 1n) lo = 1n;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if (reaches(mid)) hi = mid; else lo = mid + 1n;
  }
  return lightningFeeAcceptable(satsFor(lo, asset, prices) as bigint, terms) ? lo : null;
}

/** The order as the CCH answers `receive_btc` and `get_cch_order` (the fields Tsunagu reads). */
export interface CchOrderView {
  readonly payment_hash: string;
  readonly amount_sats: string | number;
  readonly fee_sats: string | number;
  readonly status: string;
  readonly timestamp?: string | number;
  readonly expiry_delta_seconds?: string | number;
  readonly incoming_invoice?: { Lightning?: string; Fiber?: string };
  readonly wrapped_btc_type_script?: { code_hash: string; hash_type: string; args: string };
}

/** A hex or decimal JSON number as a bigint (Fiber writes u128 amounts as hex strings). */
export function cchNumber(raw: string | number | undefined): bigint {
  if (raw === undefined || raw === null) throw new RangeError("missing number");
  if (typeof raw === "number") {
    if (!Number.isSafeInteger(raw) || raw < 0) throw new RangeError("not a whole number");
    return BigInt(raw);
  }
  if (!/^(0x[0-9a-f]+|\d+)$/i.test(raw)) throw new RangeError("not a number");
  return BigInt(raw);
}

/**
 * Check what the CCH answered against what was asked: the same hash, a Lightning invoice, the
 * fan's total being the creator's amount plus the fee, and a fee no larger than allowed. Returns
 * the problem, or null when the order can be shown to the fan. The CCH's `amount_sats` is what the
 * fan pays, fee included: a 50,000-unit invoice came back as 50,250 with a fee of 250 (spike, 07-swap.log).
 */
export function cchOrderProblem(order: CchOrderView, expected: { paymentHash: string; sats: bigint; maxFeeSats: bigint }): string | null {
  if (order.payment_hash?.toLowerCase() !== expected.paymentHash.toLowerCase()) return "the order is for another payment";
  if (!order.incoming_invoice?.Lightning) return "the order has no Lightning invoice";
  let amount: bigint;
  let fee: bigint;
  try {
    amount = cchNumber(order.amount_sats);
    fee = cchNumber(order.fee_sats);
  } catch {
    return "the order's amounts are unreadable";
  }
  if (amount - fee !== expected.sats) return `the order pays ${amount - fee} sats, not ${expected.sats}`;
  if (fee > expected.maxFeeSats) return `the fee of ${fee} sats is above the ${expected.maxFeeSats} sats allowed`;
  return null;
}

/** The most the CCH may charge for an amount, from the operator's settings (what the fee page says). */
export function maxCchFee(amountSats: bigint, maxBaseFeeSats: bigint, maxFeeRatePerMillion: bigint): bigint {
  return cchFee(amountSats, maxBaseFeeSats, maxFeeRatePerMillion);
}

/** What a fan sees about their Lightning payment. */
export type LightningFanState =
  /** The Lightning invoice can be paid now. */
  | "awaiting"
  /** The fan paid; the swap is on its way to the creator's pocket. */
  | "on-its-way"
  /** The fan paid, and the creator's pocket is away: it completes when she is back, or the fan is refunded at the expiry. */
  | "waiting-for-creator"
  | "paid"
  /** The fan paid and the payment was given back in full. */
  | "refunded"
  /** Nobody paid before the invoice expired; nothing was taken. */
  | "expired";

export interface LightningObservation {
  /** The CCH order's status (Pending, IncomingAccepted, OutgoingInFlight, OutgoingSuccess, Success, Failed), or null when it couldn't be read. */
  readonly cch: string | null;
  /** The payment request's own state in Tsunagu (open, waiting, paid, failed, expired, refunded…). */
  readonly request: string;
  /** Whether the CCH was ever seen holding the fan's payment (IncomingAccepted or later). */
  readonly fanPaid: boolean;
  /** Whether the invoice's expiry has passed. */
  readonly expired: boolean;
}

/**
 * The fan's state, from the CCH order (the truth about the fan's Lightning money) and the payment
 * request (the truth about the creator's side). Paid only when the creator's side is paid or the
 * CCH says Success; refunded only when the fan had paid and the CCH failed it; expired when nobody
 * paid in time.
 */
export function lightningFanState(o: LightningObservation): LightningFanState {
  if (o.request === "paid" || o.cch === "Success" || o.cch === "OutgoingSuccess") return "paid";
  if (o.cch === "Failed") return o.fanPaid ? "refunded" : "expired";
  if (o.cch === "IncomingAccepted" || o.cch === "OutgoingInFlight" || o.fanPaid) {
    if (o.request === "failed" || o.request === "refunded" || o.request === "expired") return o.expired ? "refunded" : "on-its-way";
    return o.request === "waiting" ? "waiting-for-creator" : "on-its-way";
  }
  if (o.expired || o.request === "expired" || o.request === "failed") return "expired";
  return "awaiting";
}

/** True once the fan's Lightning money is held by the CCH (or has gone through). */
export function cchFanPaid(status: string | null): boolean {
  return status === "IncomingAccepted" || status === "OutgoingInFlight" || status === "OutgoingSuccess" || status === "Success";
}

/**
 * The CCH order's status as the payer's side of the payment request (the CCH pays the creator for
 * the fan): held or on its way reads as in flight, either success as success, and only the order's
 * own Failed as failed. A Pending order has no payment yet.
 */
export function cchPayerStatus(status: string | null | undefined): "Inflight" | "Success" | "Failed" | null {
  if (status === "Success" || status === "OutgoingSuccess") return "Success";
  if (status === "Failed") return "Failed";
  if (status === "IncomingAccepted" || status === "OutgoingInFlight") return "Inflight";
  return null;
}

/** States after which nothing about a Lightning payment can change. */
export function lightningFinal(state: LightningFanState): boolean {
  return state === "paid" || state === "refunded" || state === "expired";
}
