"use client";

import { formatCkb, formatLocalMinor, LOCAL_CURRENCIES, localToShannons, parseCkb, parseLocal, type LocalPricing } from "@tsunagu/core";
import { useEffect, useState } from "react";
import { loadRates, type Rates } from "./LocalPrice";

const NAMES: Record<string, string> = {
  ckb: "CKB", usd: "US dollars", eur: "Euros", gbp: "Pounds", jpy: "Yen", krw: "Won", php: "Pesos", idr: "Rupiah",
  thb: "Baht", vnd: "Dong", myr: "Ringgit", sgd: "Singapore dollars", inr: "Rupees",
};

/**
 * The unit a creator prices a block in: CKB, or their own currency (ADR-9 amended). In a local
 * currency each price is kept as entered, and every payment converts it at that moment's rate; the
 * CKB figure the editor shows is only today's equivalent.
 */
export function usePriceUnit(initial: LocalPricing | null | undefined, wording: { noun?: string; ckbExample?: string } = {}) {
  // "The price is a number of CKB, like 5" for one price; "Amounts are numbers of …" for several.
  const noun = wording.noun ?? "The price";
  const verb = /^The /.test(noun) ? "is a number" : "are numbers";
  const [unit, setUnit] = useState<string>(initial?.currency ?? "ckb");
  const [rates, setRates] = useState<Rates | null>(null);
  useEffect(() => { void loadRates().then(setRates); }, []);
  const perCkb = unit === "ckb" ? 1 : rates?.perCkb[unit];
  const code = unit.toUpperCase();

  /** Text the creator typed → today's CKB in shannons, or null if it isn't a price (or no rate). */
  function parse(text: string): bigint | null {
    try {
      if (unit === "ckb") return parseCkb(text);
      if (!perCkb) return null;
      return localToShannons(parseLocal(text, unit), unit, perCkb);
    } catch { return null; }
  }
  /** Text → minor units in the local currency, or null. */
  function minor(text: string): string | null {
    try { return unit === "ckb" ? null : parseLocal(text, unit).toString(); } catch { return null; }
  }
  /** The `local` entry to save with the config: each field's text in minor units, or null for CKB. */
  function local(fields: Record<string, string | string[]>): { currency: string; fields: Record<string, string | string[]> } | null {
    if (unit === "ckb") return null;
    const out: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (Array.isArray(v)) { const xs = v.map(minor); if (xs.some((x) => x === null)) return null; out[k] = xs as string[]; }
      else { const x = minor(v); if (x === null) return null; out[k] = x; }
    }
    return { currency: unit, fields: out };
  }
  /** The starting text for a field: its local amount if the block is priced locally, else its CKB. */
  function initialText(shannons: string | bigint, field: string, index?: number): string {
    const v = initial?.fields[field];
    const m = Array.isArray(v) ? v[index ?? 0] : v;
    if (initial && typeof m === "string") return formatLocalMinor(BigInt(m), initial.currency);
    return formatCkb(BigInt(shannons)).replace(/,/g, "");
  }
  /** What a parse failure means, in words. */
  const problem = unit !== "ckb" && !perCkb
    ? `Today's ${code} rate isn't available yet; try again in a moment, or price in CKB`
    : `${noun} ${verb} of ${unit === "ckb" ? `CKB, like ${wording.ckbExample ?? "10"}` : `${code}, like ${LOCAL_CURRENCIES[unit] === 0 ? "500" : "4.50"}`}`;
  const label = code;
  /** "≈ 120 CKB today", for a price typed in a local currency. */
  function today(text: string): string | null {
    if (unit === "ckb") return null;
    const s = parse(text);
    return s === null ? null : `≈ ${formatCkb(s)} CKB today; each payment uses the rate at that moment`;
  }
  const select = (
    <label className="form-field">
      <span>Price in</span>
      <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-describedby="price-unit-hint">
        {["ckb", ...Object.keys(LOCAL_CURRENCIES)].map((c) => <option key={c} value={c}>{NAMES[c] ?? c.toUpperCase()} ({c.toUpperCase()})</option>)}
      </select>
      <span id="price-unit-hint" className="sub">{unit === "ckb" ? "Fans pay this many CKB." : `Fans pay today's CKB for your ${code} price.`}</span>
    </label>
  );
  return { unit, label, parse, local, initialText, problem, today, select };
}
