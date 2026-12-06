import "server-only";
import { applyLocalPricing, localPricingFromJson, type AssetId, type LocalPricing } from "@tsunagu/core";
import { currentRates, type RateCurrency, type Rates } from "./rates";

/** A block's local pricing, read from its stored config (`config.local`). */
export function localOf(rawConfig: unknown): LocalPricing | null {
  return localPricingFromJson((rawConfig as { local?: unknown } | null)?.local);
}

/** Refused because a price set in a local currency needs today's rate and none is available. */
export class RatesUnavailableError extends Error {
  constructor(currency: string) {
    super(`This price is set in ${currency.toUpperCase()} and today's rate isn't available. Nothing was taken; try again in a few minutes.`);
  }
}

/** A payment converts only at a rate at most this old (the price display may use an older one). */
export const CHARGE_RATE_MAX_AGE_MS = 30 * 60_000;

/**
 * How much one unit of the asset is worth in a local currency. CKB floats (the rate source's
 * price); RUSD is pegged to the dollar, so in dollars it is exactly 1 and in other currencies it
 * is the dollar's rate (derived from the same source's CKB prices, so both stay consistent).
 */
export function perUnit(rates: Rates | null, asset: AssetId, currency: string): number | undefined {
  const c = currency as RateCurrency;
  if (asset === "ckb") return rates?.perCkb[c];
  if (c === "usd") return 1;
  const ckbInUsd = rates?.perCkb.usd;
  const ckbInC = rates?.perCkb[c];
  return ckbInUsd && ckbInC ? ckbInC / ckbInUsd : undefined;
}

/**
 * The block's config with every locally priced field in its asset at today's rate (ADR-9 amended).
 * A block priced in its asset comes back unchanged. Never charges at a missing rate, or one older
 * than CHARGE_RATE_MAX_AGE_MS (the cache keeps older ones for display only): it refuses. A RUSD
 * block priced in dollars needs no rate at all.
 */
export async function priced<T extends object>(view: { config: T; local?: LocalPricing | null; asset?: AssetId }): Promise<T> {
  if (!view.local) return view.config;
  const asset = view.asset ?? "ckb";
  if (asset === "rusd" && view.local.currency === "usd") return applyLocalPricing(view.config, view.local, 1);
  const rates = await currentRates();
  const rate = perUnit(rates, asset, view.local.currency);
  const fresh = rates ? Date.now() - Date.parse(rates.at) <= CHARGE_RATE_MAX_AGE_MS : false;
  if (!rate || !fresh) throw new RatesUnavailableError(view.local.currency);
  return applyLocalPricing(view.config, view.local, rate);
}

/**
 * Views as fans see them: each locally priced block's amounts (in its asset) at today's rate, so every page,
 * embed and API answer shows what a payment would actually charge. Without a rate the stored
 * amounts are kept for display only; charging refuses (see `priced`).
 */
export async function todayPrices<T extends { config: object; local?: LocalPricing | null; asset?: AssetId }>(views: T[]): Promise<T[]> {
  if (!views.some((v) => v.local)) return views;
  const rates = await currentRates();
  return views.map((v) => {
    const rate = v.local ? perUnit(rates, v.asset ?? "ckb", v.local.currency) : undefined;
    return v.local && rate ? { ...v, config: applyLocalPricing(v.config, v.local, rate) } : v;
  });
}
