import { Fragment } from "react";
import { formatAmount, formatTotals, totalsEntries, type AssetTotals } from "@tsunagu/core";
import { LocalPrice } from "./LocalPrice";

/**
 * "70.38 CKB · 4.95 RUSD" with each amount kept whole: a line may break between the assets, never
 * inside one ("4.95 / RUSD"). CKB and RUSD are never added together.
 */
export function TotalsText({ totals, empty = "0 CKB", stacked = false }: { totals: AssetTotals; empty?: string; stacked?: boolean }) {
  const entries = totalsEntries(totals);
  if (entries.length === 0) return <>{formatTotals(totals, empty)}</>;
  // Stacked: one asset per line, for a narrow figure column (no dangling "·" at a line's end).
  if (stacked) return <>{entries.map(([asset, amount]) => <span key={asset} className="nowrap totals-line">{formatAmount(amount, asset)}</span>)}</>;
  return <>{entries.map(([asset, amount], i) => (
    <Fragment key={asset}>{i > 0 && " · "}<span className="nowrap">{formatAmount(amount, asset)}</span></Fragment>
  ))}</>;
}

/**
 * Each asset's total in the viewer's own money ("≈ $0.72 · ≈ $4.95"), for a total a creator reads at
 * a glance; nothing when there is no total or no rate (creator audit P1-5).
 */
export function TotalsLocal({ totals }: { totals: AssetTotals }) {
  const entries = totalsEntries(totals).filter(([asset, amount]) => asset !== "wbtc" && amount > 0n);
  if (entries.length === 0) return null;
  return <>{entries.map(([asset, amount], i) => (
    <Fragment key={asset}>{i > 0 && " · "}<LocalPrice shannons={amount} asset={asset} /></Fragment>
  ))}</>;
}
