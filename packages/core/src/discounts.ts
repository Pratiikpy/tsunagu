/**
 * Discount codes for shop items (ADR-221). A creator makes a code; a buyer types it at checkout.
 * A code takes a percentage or a fixed amount off the items, never off the delivery fee, and the
 * buyer still pays at least the smallest payment Tsunagu takes. Tsunagu's 1% is on what the buyer
 * actually pays, so a discount lowers the fee with the price.
 */
import { TIP_MAX, TIP_MIN } from "./blocks.js";
import type { Check } from "./rules.js";

export type DiscountKind = "percent" | "fixed";

export interface DiscountCode {
  readonly code: string;
  readonly kind: DiscountKind;
  /** Whole percent off the items, 1 to DISCOUNT_MAX_PERCENT (percent codes only). */
  readonly percent: number | null;
  /**
   * The amount off (fixed codes only), in the smallest unit of `currency`: shannons for "ckb" and
   * "rusd", minor units (cents, whole yen) for a local currency such as "jpy".
   */
  readonly amount: bigint | null;
  /** What `amount` is counted in: the block's asset, or the local currency its prices are set in. */
  readonly currency: string;
  /** At most this many orders may use it; null for no limit. */
  readonly maxUses: number | null;
  /** It stops working at this moment; null for never. */
  readonly expiresAt: Date | null;
  readonly active: boolean;
  /** Only for this item; null for every shop item of the creator. */
  readonly blockId: string | null;
}

export const DISCOUNT_CODE_PATTERN = /^[A-Z0-9-]{3,20}$/;
export const DISCOUNT_MAX_PERCENT = 90;
export const DISCOUNT_MAX_USES = 100_000;
export const DISCOUNT_MAX_CODES = 50;

/** What a buyer typed, as the code is stored: trimmed and upper case. */
export function normalizeDiscountCode(typed: string): string {
  return typed.trim().toUpperCase();
}

const fail = (field: string, reason: string): Check => ({ ok: false, field, reason });

/** Whether a code the creator is making can be saved. `now` is used for the expiry check. */
export function validateDiscountCode(d: Omit<DiscountCode, "active">, now: Date): Check {
  if (!DISCOUNT_CODE_PATTERN.test(d.code)) return fail("code", "Use 3 to 20 letters, numbers or dashes, like SPRING10");
  if (d.kind === "percent") {
    if (d.percent === null || !Number.isInteger(d.percent) || d.percent < 1 || d.percent > DISCOUNT_MAX_PERCENT) return fail("percent", `Take off between 1% and ${DISCOUNT_MAX_PERCENT}%`);
    if (d.amount !== null) return fail("amount", "A percentage code has no fixed amount");
  } else if (d.kind === "fixed") {
    if (d.amount === null || d.amount <= 0n) return fail("amount", "Say how much comes off");
    if (d.percent !== null) return fail("percent", "A fixed code has no percentage");
    if ((d.currency === "ckb" || d.currency === "rusd") && (d.amount < TIP_MIN || d.amount > TIP_MAX)) return fail("amount", "Take off between 1 and 100,000");
  } else {
    return fail("kind", "Choose a percentage or a fixed amount");
  }
  if (d.maxUses !== null && (!Number.isInteger(d.maxUses) || d.maxUses < 1 || d.maxUses > DISCOUNT_MAX_USES)) return fail("maxUses", `A limit is a whole number from 1 to ${DISCOUNT_MAX_USES.toLocaleString("en-US")}`);
  if (d.expiresAt !== null && d.expiresAt.getTime() <= now.getTime()) return fail("expiresAt", "Choose an end date in the future");
  return { ok: true };
}

/**
 * Why this code can't be used on this order right now, in words for the buyer, or null if it can.
 * `uses` counts orders already paid with it or still being paid. `pricedIn` is what the item's
 * prices are set in (the asset, or the local currency), which a fixed code must match.
 */
export function discountRefusal(d: DiscountCode, at: { now: Date; uses: number; blockId: string; pricedIn: string }): string | null {
  if (!d.active) return "This code isn't active.";
  if (d.blockId !== null && d.blockId !== at.blockId) return "This code is for a different item.";
  if (d.expiresAt !== null && d.expiresAt.getTime() <= at.now.getTime()) return "This code has ended.";
  if (d.maxUses !== null && at.uses >= d.maxUses) return "This code has been used up.";
  if (d.kind === "fixed" && d.currency !== at.pricedIn) return `This code takes an amount in ${d.currency.toUpperCase()} off, and this item is priced in ${at.pricedIn.toUpperCase()}.`;
  return null;
}

/**
 * What comes off the items: a percentage rounded down to the smallest unit, or the fixed amount
 * (already in the asset), never more than the items cost.
 */
export function discountOff(d: Pick<DiscountCode, "kind" | "percent">, items: bigint, fixedInAsset: bigint | null): bigint {
  const off = d.kind === "percent" ? (items * BigInt(d.percent ?? 0)) / 100n : (fixedInAsset ?? 0n);
  return off > items ? items : off < 0n ? 0n : off;
}

/** The order's total after the discount, or why it can't be paid that way. */
export function discountedTotal(items: bigint, deliveryFee: bigint, off: bigint, symbol = "CKB"): { total: bigint } | { refusal: string } {
  const total = items - off + deliveryFee;
  if (total < TIP_MIN) return { refusal: `With this code the total is below 1 ${symbol}, the smallest payment Tsunagu takes, so it can't be used on this order.` };
  return { total };
}
