import { SHANNONS_PER_CKB } from "./money.js";

/**
 * Prices a creator sets in their own currency (ADR-9, amended 6 Dec). A block's config may carry
 * `local`: a currency and, for each price field, the amount in that currency's minor units (cents,
 * or whole yen). Each payment converts at that moment's rate, so the CKB charged follows the rate;
 * a held payment (group order, goal, request) fixes its CKB amount when the hold starts.
 */
export interface LocalPricing {
  readonly currency: string;
  /** Field name → amount in minor units (a list for a field that is a list, such as tip amounts). */
  readonly fields: Readonly<Record<string, string | readonly string[]>>;
}

/** Currencies the app prices in, with their minor-unit decimals. */
export const LOCAL_CURRENCIES: Readonly<Record<string, number>> = {
  usd: 2, eur: 2, gbp: 2, jpy: 0, krw: 0, php: 2, idr: 0, thb: 2, vnd: 0, myr: 2, sgd: 2, inr: 2,
};

export function localDecimals(currency: string): number {
  return LOCAL_CURRENCIES[currency] ?? 2;
}

/** "12.50" in a currency → minor units (1250); throws on a malformed or negative amount. */
export function parseLocal(input: string, currency: string): bigint {
  const d = localDecimals(currency);
  const t = input.trim().replace(/,/g, "");
  const m = new RegExp(String.raw`^(\d{1,12})(?:\.(\d{1,${Math.max(d, 1)}}))?$`).exec(t);
  if (!m || (d === 0 && m[2])) throw new RangeError(d === 0 ? "Whole amounts only" : `At most ${d} decimals`);
  return BigInt(m[1] as string) * 10n ** BigInt(d) + BigInt((m[2] ?? "").padEnd(d, "0") || "0");
}

/** Minor units → "12.50" (no symbol). */
export function formatLocalMinor(minor: bigint, currency: string): string {
  const d = localDecimals(currency);
  if (d === 0) return minor.toString();
  const s = minor.toString().padStart(d + 1, "0");
  return `${s.slice(0, -d)}.${s.slice(-d)}`;
}

/**
 * A local amount in shannons at a rate of `perCkb` (local units per CKB), rounded up to the
 * shannon so the creator never receives less than their price.
 */
export function localToShannons(minor: bigint, currency: string, perCkb: number): bigint {
  if (!(perCkb > 0) || !Number.isFinite(perCkb)) throw new RangeError("no usable rate");
  const scale = 1_000_000_000n;
  const rateScaled = BigInt(Math.round(perCkb * Number(scale)));
  if (rateScaled <= 0n) throw new RangeError("no usable rate");
  const numerator = minor * SHANNONS_PER_CKB * scale;
  const denominator = rateScaled * 10n ** BigInt(localDecimals(currency));
  return (numerator + denominator - 1n) / denominator;
}

/**
 * A local amount in shannons at `perCkb`, rounded down: for money taken off a price (a discount),
 * so the buyer is never promised more off than the code says.
 */
export function localToShannonsDown(minor: bigint, currency: string, perCkb: number): bigint {
  if (!(perCkb > 0) || !Number.isFinite(perCkb)) throw new RangeError("no usable rate");
  const scale = 1_000_000_000n;
  const rateScaled = BigInt(Math.round(perCkb * Number(scale)));
  if (rateScaled <= 0n) throw new RangeError("no usable rate");
  return (minor * SHANNONS_PER_CKB * scale) / (rateScaled * 10n ** BigInt(localDecimals(currency)));
}

export function localPricingFromJson(raw: unknown): LocalPricing | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.currency !== "string" || !(r.currency in LOCAL_CURRENCIES) || typeof r.fields !== "object" || r.fields === null) return null;
  const fields: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(r.fields as Record<string, unknown>)) {
    if (typeof v === "string" && /^[0-9]{1,20}$/.test(v)) fields[k] = v;
    else if (Array.isArray(v) && v.length > 0 && v.length <= 12 && v.every((x) => typeof x === "string" && /^[0-9]{1,20}$/.test(x))) fields[k] = v as string[];
    else return null;
  }
  return Object.keys(fields).length > 0 ? { currency: r.currency, fields } : null;
}

/**
 * The config with each locally priced field replaced by its CKB amount at `perCkb`. Fields the
 * config doesn't have are ignored, so a stale entry can't add a price that isn't there.
 */
export function applyLocalPricing<T extends object>(config: T, local: LocalPricing, perCkb: number): T {
  const out: Record<string, unknown> = { ...(config as Record<string, unknown>) };
  for (const [field, value] of Object.entries(local.fields)) {
    // "list[].key": one amount per element of a list of objects (a shop's delivery fees).
    const nested = /^(\w+)\[\]\.(\w+)$/.exec(field);
    if (nested && Array.isArray(value)) {
      const [, list, key] = nested as unknown as [string, string, string];
      const items = out[list];
      if (Array.isArray(items) && items.length === value.length) {
        out[list] = items.map((item, i) => ({ ...(item as object), [key]: localToShannons(BigInt(value[i] as string), local.currency, perCkb) }));
      }
      continue;
    }
    if (!(field in out)) continue;
    out[field] = Array.isArray(value)
      ? value.map((v) => localToShannons(BigInt(v), local.currency, perCkb))
      : localToShannons(BigInt(value as string), local.currency, perCkb);
  }
  return out as T;
}
