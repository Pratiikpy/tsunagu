"use client";

import { formatAmount, formatLocalMinor, formatLocalMoney, type AssetId } from "@tsunagu/core";
import { LocalPrice } from "./LocalPrice";

import type { CreatorPrice } from "./creator-price";

/**
 * A price as a fan reads it (ADR-172). Set by the creator in her own money, that leads ("₱350") with
 * today's amount under it ("12,345 CKB"); otherwise the amount leads with the fan's own money under
 * it ("12 CKB" over "≈ $0.02"). `suffix` is a unit after it ("/mo"); `prefix` a word before it ("from").
 */
export function PriceTag({ shannons, asset, prefix = "", suffix = "", size = 14, local = null, fixedLine = null }: {
  shannons: bigint | string; asset: AssetId; prefix?: string; suffix?: string; size?: number; local?: CreatorPrice | null;
  /** For held money whose amount was fixed when it opened (ADR-223): replaces "today", e.g. "fixed when it opened". */
  fixedLine?: string | null }) {
  const v = typeof shannons === "bigint" ? shannons : BigInt(shannons);
  if (local) {
    const own = formatLocalMoney(Number(formatLocalMinor(BigInt(local.minor), local.currency)), local.currency, "en-GB");
    return (
      <span className="price-tag" data-testid="creator-price">
        <span className="display" style={{ fontSize: size }}>{prefix}{own}{suffix}</span>
        <span className="local-price">{formatAmount(v, asset)} {fixedLine ?? "today"}</span>
      </span>
    );
  }
  return (
    <span className="price-tag">
      <span className="display" style={{ fontSize: size }}>{prefix}{formatAmount(v, asset)}{suffix}</span>
      <LocalPrice shannons={v} asset={asset} suffix={suffix} />
    </span>
  );
}
