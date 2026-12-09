import "server-only";

/**
 * CKB's price in local currencies, for showing amounts in people's own money (ADR-9, as amended),
 * and Bitcoin's, for pricing a Lightning payment in sats (PLAN 10.1).
 * Fetched server side from CoinGecko's public price endpoint, with no user data, cached for ten
 * minutes; if the source is down, the last good rates stay in use for up to a day, then none.
 */
export const RATE_CURRENCIES = ["usd", "eur", "gbp", "jpy", "krw", "php", "idr", "thb", "vnd", "myr", "sgd", "inr"] as const;
export type RateCurrency = (typeof RATE_CURRENCIES)[number];
export interface Rates {
  source: string; at: string; perCkb: Partial<Record<RateCurrency, number>>;
  /** Bitcoin's price in the same currencies; absent when the source didn't give it. */
  perBtc?: Partial<Record<RateCurrency, number>>;
}

const FRESH_MS = 10 * 60_000;
const STALE_LIMIT_MS = 24 * 60 * 60_000;
const SOURCE = `https://api.coingecko.com/api/v3/simple/price?ids=nervos-network,bitcoin&vs_currencies=${RATE_CURRENCIES.join(",")}`;

/**
 * One cache per server process. Next.js bundles pages and API routes as separate module instances,
 * so a module-level cache gave the page and the payment routes different rates (a 3.6% gap seen
 * on 6 Dec): the price shown and the price charged must come from the same rate.
 */
const shared = globalThis as unknown as { tsunaguRates?: { cached: { rates: Rates; fetchedAt: number } | null; inFlight: Promise<Rates | null> | null } };
const state = (shared.tsunaguRates ??= { cached: null, inFlight: null });

async function fetchRates(): Promise<Rates | null> {
  try {
    const r = await fetch(SOURCE, { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
    if (!r.ok) return null;
    const j = (await r.json()) as { "nervos-network"?: Record<string, unknown>; bitcoin?: Record<string, unknown> };
    const prices = (raw: Record<string, unknown>) => {
      const out: Partial<Record<RateCurrency, number>> = {};
      for (const c of RATE_CURRENCIES) {
        const v = raw[c];
        if (typeof v === "number" && Number.isFinite(v) && v > 0) out[c] = v;
      }
      return out;
    };
    const perCkb = prices(j["nervos-network"] ?? {});
    const perBtc = prices(j.bitcoin ?? {});
    if (!Object.keys(perCkb).length) return null;
    return { source: "CoinGecko", at: new Date().toISOString(), perCkb, ...(Object.keys(perBtc).length ? { perBtc } : {}) };
  } catch {
    return null;
  }
}

/** Current rates, or null when no trustworthy rate is available. */
export async function currentRates(): Promise<Rates | null> {
  const now = Date.now();
  const cached = state.cached;
  if (cached && now - cached.fetchedAt < FRESH_MS) return cached.rates;
  state.inFlight ??= fetchRates().finally(() => { state.inFlight = null; });
  const fresh = await state.inFlight;
  if (fresh) { state.cached = { rates: fresh, fetchedAt: now }; return fresh; }
  return cached && now - cached.fetchedAt < STALE_LIMIT_MS ? cached.rates : null;
}

/** The quote stored with a payment: what CKB was worth when it was asked for (shown on the receipt). */
export async function quoteFor(): Promise<Rates | null> {
  return currentRates().catch(() => null);
}
