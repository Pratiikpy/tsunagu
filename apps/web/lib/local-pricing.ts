import "server-only";
import { applyLocalPricing, localPricingFromJson, type LocalPricing } from "@tsunagu/core";
import { currentRates, type RateCurrency } from "./rates";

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

/**
 * The block's config with every locally priced field in CKB at today's rate (ADR-9 amended). A
 * block priced in CKB comes back unchanged. Never charges at a missing rate, or one older than
 * CHARGE_RATE_MAX_AGE_MS (the cache keeps older ones for display only): it refuses.
 */
/** A payment converts only at a rate at most this old (the price display may use an older one). */
export const CHARGE_RATE_MAX_AGE_MS = 30 * 60_000;

export async function priced<T extends object>(view: { config: T; local?: LocalPricing | null }): Promise<T> {
  if (!view.local) return view.config;
  const rates = await currentRates();
  const perCkb = rates?.perCkb[view.local.currency as RateCurrency];
  const fresh = rates ? Date.now() - Date.parse(rates.at) <= CHARGE_RATE_MAX_AGE_MS : false;
  if (!perCkb || !fresh) throw new RatesUnavailableError(view.local.currency);
  return applyLocalPricing(view.config, view.local, perCkb);
}

/**
 * Views as fans see them: each locally priced block's CKB amounts at today's rate, so every page,
 * embed and API answer shows what a payment would actually charge. Without a rate the stored
 * amounts are kept for display only; charging refuses (see `priced`).
 */
export async function todayPrices<T extends { config: object; local?: LocalPricing | null }>(views: T[]): Promise<T[]> {
  if (!views.some((v) => v.local)) return views;
  const rates = await currentRates();
  return views.map((v) => {
    const perCkb = v.local ? rates?.perCkb[v.local.currency as RateCurrency] : undefined;
    return v.local && perCkb ? { ...v, config: applyLocalPricing(v.config, v.local, perCkb) } : v;
  });
}
