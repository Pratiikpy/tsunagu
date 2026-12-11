"use client";

import { formatAmount, formatLocalMinor, formatLocalMoney, type AssetId } from "@tsunagu/core";
import { LocalPrice } from "./LocalPrice";

/** A price the creator set in her own money: its currency and amount in minor units (ADR-9). */
export type CreatorPrice = { currency: string; minor: string };

/**
 * A price as a fan reads it (ADR-172). Set by the creator in her own money, that leads ("₱350") with
 * today's amount under it ("12,345 CKB"); otherwise the amount leads with the fan's own money under
 * it ("12 CKB" over "≈ $0.02"). `suffix` is a unit after it ("/mo"); `prefix` a word before it ("from").
 */
export function PriceTag({ shannons, asset, prefix = "", suffix = "", size = 14, local = null }: {
  shannons: bigint | string; asset: AssetId; prefix?: string; suffix?: string; size?: number; local?: CreatorPrice | null }) {
  const v = typeof shannons === "bigint" ? shannons : BigInt(shannons);
  if (local) {
    const own = formatLocalMoney(Number(formatLocalMinor(BigInt(local.minor), local.currency)), local.currency, "en-GB");
    return (
      <span className="price-tag" data-testid="creator-price">
        <span className="display" style={{ fontSize: size }}>{prefix}{own}{suffix}</span>
        <span className="local-price">{formatAmount(v, asset)} today</span>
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

/** A view's creator-set price for one field ("price", or the first of "amounts"), or null. */
export function creatorPriceOf(local: { currency: string; fields: Readonly<Record<string, string | readonly string[]>> } | null | undefined, field: string): CreatorPrice | null {
  const v = local?.fields[field];
  const minor = typeof v === "string" ? v : Array.isArray(v) ? (v[0] as string | undefined) : undefined;
  return local && minor ? { currency: local.currency, minor } : null;
}
