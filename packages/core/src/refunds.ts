import { grossForNet } from "./money.js";

/**
 * Refunds by the creator (ADR-190). A sale she can't or won't honour goes back in full: the payer
 * receives every unit they paid, Tsunagu's fee included, and the creator's pocket sends it plus the
 * 1% fee the network takes on the way back. Holds (group orders, goals, questions) never need this:
 * their money returns on its own.
 */

/** Payment purposes a creator can refund: instant sales that reached her pocket. */
export const REFUNDABLE_PURPOSES = ["tip", "shop_item", "unlock", "metered", "membership", "invoice", "ask"] as const;
export type RefundablePurpose = (typeof REFUNDABLE_PURPOSES)[number];

export function isRefundablePurpose(purpose: string): purpose is RefundablePurpose {
  return (REFUNDABLE_PURPOSES as readonly string[]).includes(purpose);
}

/** The longest a refund note may be. */
export const REFUND_REASON_MAX = 200;

/** A refund is offered for this long after the sale; older sales are settled business. */
export const REFUND_WINDOW_DAYS = 180;

export interface RefundQuote {
  /** What reaches the payer: exactly what they paid for the sale. */
  readonly toPayer: bigint;
  /** What leaves the creator's pocket: that plus the 1% the return payment's network fee takes. */
  readonly fromCreator: bigint;
  /** The fee on the way back (part of fromCreator). */
  readonly returnFee: bigint;
  /** What the creator gives up compared with never having sold: fromCreator less what she received. */
  readonly creatorCost: bigint;
}

/**
 * The amounts of a full refund. `received` is what reached the creator from the sale; `saleFee` the
 * fee the payer paid on top of it. The payer gets back received + saleFee; the creator pays the
 * gross that delivers exactly that through a 1% hop.
 */
export function refundQuote(received: bigint, saleFee: bigint, feeBasisPoints: number): RefundQuote {
  if (received <= 0n) throw new RangeError("Nothing was received");
  if (saleFee < 0n) throw new RangeError("Fee can't be negative");
  const toPayer = received + saleFee;
  const fromCreator = grossForNet(toPayer, feeBasisPoints);
  return { toPayer, fromCreator, returnFee: fromCreator - toPayer, creatorCost: fromCreator - received };
}

export interface RefundableFacts {
  readonly purpose: string;
  readonly status: string;
  /** The payer's account, or null for an outside payer (a Lightning wallet or an app's node). */
  readonly payerUserId: string | null;
  /** The payer's pocket can receive: it exists and has a hub account. */
  readonly payerHasPocket: boolean;
  readonly paidAt: Date;
  /** A refund of this sale already landed or is on its way. */
  readonly alreadyRefunding: boolean;
  /** Paid with Bitcoin Lightning through the bridge. */
  readonly lightning: boolean;
}

/** Why this sale can't be refunded from Tsunagu, in the creator's words, or null when it can. */
export function refundRefusal(f: RefundableFacts, now = new Date()): string | null {
  if (f.alreadyRefunding) return "This payment is already refunded, or its refund is on its way";
  if (!isRefundablePurpose(f.purpose)) return "Only sales can be refunded here. Group orders, goals and questions give money back on their own";
  if (f.status !== "paid") return "Only a payment that has landed can be refunded";
  if (f.lightning || !f.payerUserId) {
    return "This was paid from outside Tsunagu (a Lightning wallet or an app), so there is no pocket to send it back to. Reach the buyer the way their note says and settle it with them directly";
  }
  if (!f.payerHasPocket) return "The buyer has no pocket to receive it yet. Ask them to open Tsunagu once, then refund again";
  if (now.getTime() - f.paidAt.getTime() > REFUND_WINDOW_DAYS * 86_400_000) return `Refunds are offered for ${REFUND_WINDOW_DAYS} days after a sale`;
  return null;
}

/** A refund note, trimmed, or an error sentence. */
export function refundReason(raw: unknown): { reason: string | null } | { error: string } {
  if (raw === undefined || raw === null) return { reason: null };
  if (typeof raw !== "string") return { error: "The note could not be read" };
  const t = raw.trim().replace(/\s+/g, " ");
  if (t.length > REFUND_REASON_MAX) return { error: `Keep the note under ${REFUND_REASON_MAX + 1} characters` };
  return { reason: t || null };
}
