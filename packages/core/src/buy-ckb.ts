/**
 * Where a person can buy CKB with their own money (the guided start on mainnet, PLAN 10.2). Only
 * exchanges that CoinGecko's market list showed trading CKB, not stale, on the day below; each link
 * is the exchange's own CKB market as CoinGecko lists it. The screen also checks the list live
 * (`exchangeStatus`) so an exchange that stops trading CKB is marked, not silently kept.
 */

export const CKB_EXCHANGES_CHECKED = "2026-12-09";

export interface CkbExchange {
  readonly name: string;
  /** The exchange's market name in CoinGecko's tickers, for the live check. */
  readonly market: string;
  readonly url: string;
  /** What you pay with there, in plain words. */
  readonly payWith: string;
}

export const CKB_EXCHANGES: readonly CkbExchange[] = [
  { name: "Binance", market: "Binance", url: "https://www.binance.com/en/trade/CKB_USDT", payWith: "A dollar coin (USDT or USDC) you buy there first, with a card or a bank transfer" },
  { name: "Crypto.com", market: "Crypto.com Exchange", url: "https://crypto.com/exchange/trade/spot/CKB_USD", payWith: "US dollars" },
  { name: "HTX", market: "HTX", url: "https://www.huobi.com/en-us/exchange/ckb_usdt", payWith: "A dollar coin (USDT) you buy there first" },
  { name: "Gate", market: "Gate", url: "https://www.gate.com/trade/CKB_USDT", payWith: "A dollar coin (USDT or USDC) you buy there first" },
  { name: "KuCoin", market: "KuCoin", url: "https://www.kucoin.com/trade/CKB-USDT", payWith: "A dollar coin (USDT) you buy there first" },
  { name: "Upbit", market: "Upbit", url: "https://upbit.com/exchange?code=CRIX.UPBIT.KRW-CKB", payWith: "Korean won" },
  { name: "Indodax", market: "Indodax", url: "https://indodax.com/market/CKBIDR", payWith: "Indonesian rupiah" },
];

export type ExchangeLive = "trading" | "not-trading" | "unknown";

/** The part of a CoinGecko ticker the live check reads. */
export interface MarketTicker {
  readonly market?: { readonly name?: unknown } | null;
  readonly is_stale?: unknown;
  readonly is_anomaly?: unknown;
}

/**
 * Which listed exchanges still trade CKB, from CoinGecko's tickers for nervos-network: trading
 * when any of its CKB markets is not stale. CoinGecko's `is_anomaly` only says a market's price
 * strays from the others (common on KRW and IDR pairs), not that it stopped trading, so it is not
 * read here. `tickers` null means the check itself failed, so every exchange is unknown rather
 * than wrongly "not trading".
 */
export function exchangeStatus(tickers: readonly MarketTicker[] | null, list: readonly CkbExchange[] = CKB_EXCHANGES): Record<string, ExchangeLive> {
  const out: Record<string, ExchangeLive> = {};
  for (const e of list) {
    if (tickers === null) { out[e.name] = "unknown"; continue; }
    const live = tickers.some((t) => t.market?.name === e.market && t.is_stale !== true);
    out[e.name] = live ? "trading" : "not-trading";
  }
  return out;
}
