"use client";

import { formatAmount, type AssetId } from "@tsunagu/core";
import { LocalPrice } from "./LocalPrice";

/**
 * A price as a fan reads it (ADR-172): the amount, with the fan's own money under it ("12 CKB" over
 * "≈ $0.02"). `suffix` is a unit after the amount ("/mo", "/ch"); `prefix` a word before it ("from").
 */
export function PriceTag({ shannons, asset, prefix = "", suffix = "", size = 14 }: { shannons: bigint | string; asset: AssetId; prefix?: string; suffix?: string; size?: number }) {
  const v = typeof shannons === "bigint" ? shannons : BigInt(shannons);
  return (
    <span className="price-tag">
      <span className="display" style={{ fontSize: size }}>{prefix}{formatAmount(v, asset)}{suffix}</span>
      <LocalPrice shannons={v} asset={asset === "wbtc" ? "wbtc" : asset} suffix={suffix} />
    </span>
  );
}
