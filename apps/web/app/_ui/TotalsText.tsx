import { Fragment } from "react";
import { formatAmount, formatTotals, totalsEntries, type AssetTotals } from "@tsunagu/core";

/**
 * "70.38 CKB · 4.95 RUSD" with each amount kept whole: a line may break between the assets, never
 * inside one ("4.95 / RUSD"). CKB and RUSD are never added together.
 */
export function TotalsText({ totals, empty = "0 CKB" }: { totals: AssetTotals; empty?: string }) {
  const entries = totalsEntries(totals);
  if (entries.length === 0) return <>{formatTotals(totals, empty)}</>;
  return <>{entries.map(([asset, amount], i) => (
    <Fragment key={asset}>{i > 0 && " · "}<span className="nowrap">{formatAmount(amount, asset)}</span></Fragment>
  ))}</>;
}
