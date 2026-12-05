import "server-only";

/**
 * CKB's price in local currencies, for showing amounts in people's own money (ADR-9, as amended).
 * Fetched server side from CoinGecko's public price endpoint, with no user data, cached for ten
 * minutes; if the source is down, the last good rates stay in use for up to a day, then none.
 */
export const RATE_CURRENCIES = ["usd", "eur", "gbp", "jpy", "krw", "php", "idr", "thb", "vnd", "myr", "sgd", "inr"] as const;
export type RateCurrency = (typeof RATE_CURRENCIES)[number];
export interface Rates { source: string; at: string; perCkb: Partial<Record<RateCurrency, number>> }

const FRESH_MS = 10 * 60_000;
const STALE_LIMIT_MS = 24 * 60 * 60_000;
const SOURCE = `https://api.coingecko.com/api/v3/simple/price?ids=nervos-network&vs_currencies=${RATE_CURRENCIES.join(",")}`;

let cached: { rates: Rates; fetchedAt: number } | null = null;
let inFlight: Promise<Rates | null> | null = null;

async function fetchRates(): Promise<Rates | null> {
  try {
    const r = await fetch(SOURCE, { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
    if (!r.ok) return null;
    const j = (await r.json()) as { "nervos-network"?: Record<string, unknown> };
    const raw = j["nervos-network"] ?? {};
    const perCkb: Partial<Record<RateCurrency, number>> = {};
    for (const c of RATE_CURRENCIES) {
      const v = raw[c];
      if (typeof v === "number" && Number.isFinite(v) && v > 0) perCkb[c] = v;
    }
    return Object.keys(perCkb).length ? { source: "CoinGecko", at: new Date().toISOString(), perCkb } : null;
  } catch {
    return null;
  }
}

/** Current rates, or null when no trustworthy rate is available. */
export async function currentRates(): Promise<Rates | null> {
  const now = Date.now();
  if (cached && now - cached.fetchedAt < FRESH_MS) return cached.rates;
  inFlight ??= fetchRates().finally(() => { inFlight = null; });
  const fresh = await inFlight;
  if (fresh) { cached = { rates: fresh, fetchedAt: now }; return fresh; }
  return cached && now - cached.fetchedAt < STALE_LIMIT_MS ? cached.rates : null;
}

/** The quote stored with a payment: what CKB was worth when it was asked for (shown on the receipt). */
export async function quoteFor(): Promise<Rates | null> {
  return currentRates().catch(() => null);
}
