"use client";

import { useEffect, useState } from "react";

export type Rates = { source: string; at: string; perCkb: Record<string, number> };

const REGION_CURRENCY: Record<string, string> = {
  PH: "php", JP: "jpy", KR: "krw", ID: "idr", TH: "thb", VN: "vnd", MY: "myr", SG: "sgd", IN: "inr", GB: "gbp", US: "usd",
  DE: "eur", FR: "eur", ES: "eur", IT: "eur", NL: "eur", BE: "eur", AT: "eur", IE: "eur", PT: "eur", FI: "eur", GR: "eur",
};
const STORE = "tsunagu-currency";
const SHANNONS = 100_000_000;

let ratesPromise: Promise<Rates | null> | null = null;
export function loadRates(): Promise<Rates | null> {
  ratesPromise ??= fetch("/api/rates").then((r) => (r.ok ? (r.json() as Promise<Rates>) : null)).catch(() => null);
  return ratesPromise;
}

/** The viewer's currency: their own choice if they made one, else their browser's region. */
export function viewerCurrency(): string {
  try {
    const chosen = localStorage.getItem(STORE);
    if (chosen) return chosen;
  } catch { /* storage blocked: fall back to the region */ }
  const region = (navigator.languages?.[0] ?? navigator.language ?? "").split("-")[1]?.toUpperCase() ?? "";
  return REGION_CURRENCY[region] ?? "usd";
}

export function setViewerCurrency(c: string): void {
  try { localStorage.setItem(STORE, c); } catch { /* not remembered: still applies to this page */ }
  window.dispatchEvent(new Event("tsunagu-currency"));
}

function format(amountCkb: number, currency: string): string {
  const big = Math.abs(amountCkb) >= 1 || ["jpy", "krw", "idr", "vnd"].includes(currency);
  return new Intl.NumberFormat(undefined, {
    style: "currency", currency: currency.toUpperCase(),
    maximumFractionDigits: ["jpy", "krw", "idr", "vnd"].includes(currency) ? 0 : big ? 2 : 4,
  }).format(amountCkb);
}

/**
 * "≈ ₱12.34" next to a CKB or RUSD amount, in the viewer's own money (ADR-9). Rendered only in the browser,
 * where the viewer's region is known; it shows nothing when no trustworthy rate is available.
 */
export function LocalPrice({ shannons, prefix = "≈ ", rates, asset = "ckb" }: { shannons: bigint | string | number; prefix?: string; rates?: Rates | null; asset?: "ckb" | "rusd" }) {
  const [text, setText] = useState<string | null>(null);
  const value = typeof shannons === "bigint" ? Number(shannons) : Number(shannons);
  useEffect(() => {
    let live = true;
    const update = () => void (rates !== undefined ? Promise.resolve(rates) : loadRates()).then((r) => {
      if (!live || !r) return;
      const c = viewerCurrency();
      // RUSD is worth one dollar; other currencies get there through the dollar's CKB price.
      const rate = asset === "ckb" ? r.perCkb[c] : c === "usd" ? 1 : r.perCkb[c] && r.perCkb.usd ? r.perCkb[c] / r.perCkb.usd : undefined;
      setText(rate ? `${prefix}${format((value / SHANNONS) * rate, c)}` : null);
    });
    update();
    window.addEventListener("tsunagu-currency", update);
    return () => { live = false; window.removeEventListener("tsunagu-currency", update); };
  }, [value, prefix, rates, asset]);
  return text ? <span className="local-price" data-testid="local-price">{text}</span> : null;
}

/** Lets a viewer pick the money amounts are shown in. */
export function CurrencyPicker() {
  const [c, setC] = useState<string | null>(null);
  useEffect(() => setC(viewerCurrency()), []);
  if (!c) return null;
  return (
    <label className="currency-picker">
      <span>Show amounts in</span>
      <select value={c} onChange={(e) => { setC(e.target.value); setViewerCurrency(e.target.value); }} aria-label="Show amounts in">
        {["usd", "eur", "gbp", "jpy", "krw", "php", "idr", "thb", "vnd", "myr", "sgd", "inr"].map((x) => <option key={x} value={x}>{x.toUpperCase()}</option>)}
      </select>
    </label>
  );
}
