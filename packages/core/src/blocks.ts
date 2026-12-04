/**
 * Page blocks and looks (LLD §3.2). Only the tip jar exists so far; the other block types arrive
 * with their features. Every rule here is enforced again by the server before money moves.
 */
import { SHANNONS_PER_CKB } from "./money.js";
import type { Check } from "./rules.js";

export const THEMES = ["sticker", "mochi", "notebook"] as const;
export type Theme = (typeof THEMES)[number];

/** Older accounts stored "washi" before the looks were named; it is the Sticker look. */
export function themeOf(stored: string | null | undefined): Theme {
  return (THEMES as readonly string[]).includes(stored ?? "") ? (stored as Theme) : "sticker";
}

export const TIP_MIN = 1n * SHANNONS_PER_CKB;
export const TIP_MAX = 100_000n * SHANNONS_PER_CKB;
export const TIP_MAX_AMOUNTS = 4;
export const BLOCK_TITLE_MAX = 60;
export const THANK_YOU_MAX = 280;

export interface TipConfig {
  /** Suggested amounts in shannons, ascending, 1 to 4 of them. */
  readonly amounts: readonly bigint[];
  /** Fans may type their own amount (between TIP_MIN and TIP_MAX). */
  readonly anyAmount: boolean;
  /** Fans may add a note, shown on the thank-you wall. */
  readonly messages: boolean;
  /** Shown to the fan after paying. */
  readonly thankYou: string;
}

export function defaultTipConfig(): TipConfig {
  return { amounts: [1n, 5n, 10n, 50n].map((c) => c * SHANNONS_PER_CKB), anyAmount: true, messages: true, thankYou: "Thank you so much!" };
}

const fail = (field: string, reason: string): Check => ({ ok: false, field, reason });

export function validateBlockTitle(title: string): Check {
  if (!title.trim()) return fail("title", "Give it a title");
  if (title.length > BLOCK_TITLE_MAX) return fail("title", `Keep the title under ${BLOCK_TITLE_MAX + 1} characters`);
  return { ok: true };
}

export function validateTipConfig(c: TipConfig): Check {
  if (c.amounts.length === 0 && !c.anyAmount) return fail("amounts", "Offer at least one amount, or let fans type their own");
  if (c.amounts.length > TIP_MAX_AMOUNTS) return fail("amounts", `Offer at most ${TIP_MAX_AMOUNTS} amounts`);
  for (const a of c.amounts) {
    if (a < TIP_MIN) return fail("amounts", "Each amount must be at least 1 CKB");
    if (a > TIP_MAX) return fail("amounts", "Each amount must be at most 100,000 CKB");
  }
  if (new Set(c.amounts.map(String)).size !== c.amounts.length) return fail("amounts", "Each amount can appear once");
  for (let i = 1; i < c.amounts.length; i++) {
    if ((c.amounts[i] as bigint) < (c.amounts[i - 1] as bigint)) return fail("amounts", "List the amounts from smallest to largest");
  }
  if (c.thankYou.length > THANK_YOU_MAX) return fail("thankYou", `Keep the thank-you note under ${THANK_YOU_MAX + 1} characters`);
  return { ok: true };
}

/** May a fan pay `amount` to this tip jar? */
export function tipAmountAllowed(c: TipConfig, amount: bigint): boolean {
  if (c.amounts.includes(amount)) return true;
  return c.anyAmount && amount >= TIP_MIN && amount <= TIP_MAX;
}

/** The JSON stored in `blocks.config` (amounts as decimal strings, since JSON has no bigint). */
export function tipConfigToJson(c: TipConfig): Record<string, unknown> {
  return { amounts: c.amounts.map(String), anyAmount: c.anyAmount, messages: c.messages, thankYou: c.thankYou };
}

/** Read stored or submitted config. Anything malformed is null, never a guess. */
export function tipConfigFromJson(raw: unknown): TipConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.amounts) || typeof r.anyAmount !== "boolean" || typeof r.messages !== "boolean" || typeof r.thankYou !== "string") return null;
  const amounts: bigint[] = [];
  for (const a of r.amounts) {
    if (typeof a !== "string" || !/^[0-9]{1,30}$/.test(a)) return null;
    amounts.push(BigInt(a));
  }
  return { amounts, anyAmount: r.anyAmount, messages: r.messages, thankYou: r.thankYou };
}
