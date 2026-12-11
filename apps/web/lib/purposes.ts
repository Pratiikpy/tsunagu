/** What a payment was for, in words a person reads on a receipt or in an export. */
export const PURPOSE_LABEL: Record<string, string> = {
  tip: "Treat", shop_item: "Shop order", unlock: "Unlock", invoice: "Invoice", membership: "Membership, one month",
  group_order: "Group order", goal: "Goal share", ask: "Answered question", split_payout: "Split share",
  metered: "Chapter", settle_up: "Settle-up", api_call: "App request", refund: "Refund",
};

export function purposeLabel(purpose: string): string {
  return PURPOSE_LABEL[purpose] ?? "Payment";
}
