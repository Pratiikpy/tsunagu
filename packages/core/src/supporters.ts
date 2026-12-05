import { SHANNONS_PER_CKB } from "./money.js";

/**
 * Supporter levels on a creator's thank-you wall. A level comes from what someone has paid this
 * creator in public (payments with a public note), so the wall never reveals private payments.
 */
export interface SupporterLevel {
  readonly key: "friend" | "regular" | "champion" | "patron";
  readonly name: string;
  /** A short Japanese tag, in the app's sticker style. */
  readonly jp: string;
  /** The least public total for this level, in shannons. */
  readonly min: bigint;
}

export const SUPPORTER_LEVELS: readonly SupporterLevel[] = [
  { key: "patron", name: "Patron", jp: "大旦那", min: 1000n * SHANNONS_PER_CKB },
  { key: "champion", name: "Champion", jp: "応援団", min: 200n * SHANNONS_PER_CKB },
  { key: "regular", name: "Regular", jp: "常連", min: 50n * SHANNONS_PER_CKB },
  { key: "friend", name: "Friend", jp: "なかま", min: 0n },
];

/** The level for a public total (shannons). Negative totals are not possible and count as zero. */
export function supporterLevel(totalShannons: bigint): SupporterLevel {
  const total = totalShannons < 0n ? 0n : totalShannons;
  return SUPPORTER_LEVELS.find((l) => total >= l.min) as SupporterLevel;
}

/** How much more reaches the next level, or null at the top. */
export function toNextLevel(totalShannons: bigint): { next: SupporterLevel; remaining: bigint } | null {
  const current = supporterLevel(totalShannons);
  const i = SUPPORTER_LEVELS.indexOf(current);
  const next = i > 0 ? SUPPORTER_LEVELS[i - 1] : undefined;
  return next ? { next, remaining: next.min - totalShannons } : null;
}
