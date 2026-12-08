import { sumByAsset, type AssetTotals } from "./asset-totals.js";

/**
 * Two kinds of money that are on the way to a creator but not hers yet, named once for every screen
 * (QA area F, finding 3: the pocket called held money "Waiting for you: 9.9 CKB" while Money said
 * "Held 10 CKB · Waiting 0").
 *
 * - **Held for you** (`held`): a fan committed it to a condition (a group order filling, a goal, a
 *   question answered). It reaches her when the condition is met, or goes back to the fan. On the
 *   pocket's channel it is a received payment not yet collected.
 * - **Waiting for you** (`waiting`): a payment that arrived while she was away. She accepts it by
 *   opening her pocket, or it goes back.
 *
 * Both are shown as what reaches her (the fan's payment less Tsunagu's 1%), the same amount her
 * pocket's channel shows, with what the fans put in said beside it.
 */
export const HELD_LABEL = "Held for you";
export const WAITING_LABEL = "Waiting for you";

export interface PendingRow { readonly assetId: string | null | undefined; readonly amount: bigint; readonly fee: bigint }

export interface PendingMoney {
  /** What reaches her once it lands: each payment's amount after Tsunagu's fee. */
  readonly reaches: AssetTotals;
  /** What the fans put in: each payment's amount with the fee. */
  readonly putIn: AssetTotals;
}

/** Held or waiting payments summed per asset, as what reaches her and what the fans put in. */
export function pendingMoney(rows: Iterable<PendingRow>): PendingMoney {
  const list = [...rows];
  return {
    reaches: sumByAsset(list.map((r) => ({ assetId: r.assetId, amount: r.amount }))),
    putIn: sumByAsset(list.map((r) => ({ assetId: r.assetId, amount: r.amount + r.fee }))),
  };
}
