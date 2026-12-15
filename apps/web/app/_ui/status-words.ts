/**
 * The words a person reads for where money stands, in one place (VOCABULARY.md): a stamp on a
 * joiner's row, a payment in a list, an order as a whole. Every screen that names these states
 * imports them from here, so one payment never reads "Charged" in one list and "Paid" in the next.
 */

/** One payment: a join, a pledge, a purchase. */
export const PAYMENT_WORDS: Readonly<Record<string, string>> = {
  joining: "Joining",
  held: "Held",
  paid: "Paid",
  refunded: "Returned",
  failed: "Didn't go through",
};

/** A group order or goal as a whole, as its seal shows it. */
export const ORDER_WORDS: Readonly<Record<string, string>> = {
  draft: "Draft",
  open: "Open",
  filled: "Full",
  settling: "Charging",
  partial: "Partly charged",
  complete: "Done",
  closing: "Returning",
  refunded: "Returned",
};

/** The word for one payment's state, or the raw state when it is not one people read. */
export function paymentWord(status: string): string {
  return PAYMENT_WORDS[status] ?? status;
}
