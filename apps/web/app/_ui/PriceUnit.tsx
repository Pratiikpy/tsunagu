"use client";

import { ASSET_INFO, formatCkb, formatLocalMinor, formatLocalMoney, LOCAL_CURRENCIES, localToShannons, parseCkb, parseLocal, type AssetId, type LocalPricing } from "@tsunagu/core";
import { useEffect, useState } from "react";
import { loadRates, viewerCurrency, type Rates } from "./LocalPrice";

/** One local currency per dollar, from two CKB prices; undefined if either is missing. */
const ratio = (perCkbLocal: number | undefined, perCkbUsd: number | undefined): number | undefined =>
  perCkbLocal && perCkbUsd ? perCkbLocal / perCkbUsd : undefined;

const NAMES: Record<string, string> = {
  ckb: "CKB", usd: "US dollars", eur: "Euros", gbp: "Pounds", jpy: "Yen", krw: "Won", php: "Pesos", idr: "Rupiah",
  thb: "Baht", vnd: "Dong", myr: "Ringgit", sgd: "Singapore dollars", inr: "Rupees",
};

/**
 * The unit a creator prices a block in: CKB, or their own currency (ADR-9 amended). In a local
 * currency each price is kept as entered, and every payment converts it at that moment's rate; the
 * CKB figure the editor shows is only today's equivalent.
 */
export function usePriceUnit(initial: LocalPricing | null | undefined, wording: { noun?: string; ckbExample?: string; payer?: string; /** Held money (orders, goals): the amount is fixed when it is published (ADR-223). */ fixedAtPublish?: boolean } = {}, asset: AssetId = "ckb") {
  // The block's own asset is the "ckb" unit below (its base units); RUSD reaches local currencies
  // through its dollar peg, CKB through the rate source's price.
  const sym = ASSET_INFO[asset].symbol;
  // "The price is a number of CKB, like 5" for one price; "Amounts are numbers of …" for several.
  const noun = wording.noun ?? "The price";
  const verb = /^The /.test(noun) ? "is a number" : "are numbers";
  const [unit, setUnit] = useState<string>(initial?.currency ?? "ckb");
  // Most prices are in what fans pay, already chosen above: the own-money choice opens on a tap
  // instead of standing as a second currency control on every editor (creator audit B-6).
  const [unitOpen, setUnitOpen] = useState<boolean>(Boolean(initial?.currency));
  const [rates, setRates] = useState<Rates | null>(null);
  useEffect(() => { void loadRates().then(setRates); }, []);
  // The creator's own money, for the "≈ $0.60 today" beside a price typed in the block's asset.
  const [viewer, setViewer] = useState<string | null>(null);
  useEffect(() => {
    const update = () => setViewer(viewerCurrency());
    update();
    window.addEventListener("tsunagu-currency", update);
    return () => window.removeEventListener("tsunagu-currency", update);
  }, []);
  const viewerPerUnit = viewer === null ? undefined
    : asset === "ckb" ? rates?.perCkb[viewer]
    : viewer === "usd" ? 1
    : ratio(rates?.perCkb[viewer], rates?.perCkb.usd);
  const perCkb = unit === "ckb" ? 1
    : asset === "ckb" ? rates?.perCkb[unit]
    : unit === "usd" ? 1
    : ratio(rates?.perCkb[unit], rates?.perCkb.usd);
  const code = unit === "ckb" ? sym : unit.toUpperCase();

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
    ? `Today's ${code} rate isn't available yet; try again in a moment, or price in ${sym}`
    : `${noun} ${verb} of ${unit === "ckb" ? `${sym}, like ${wording.ckbExample ?? "10"}` : `${code}, like ${LOCAL_CURRENCIES[unit] === 0 ? "500" : "4.50"}`}`;
  const label = code;
  /** "≈ 120 CKB today", for a price typed in a local currency. */
  function today(text: string): string | null {
    if (unit === "ckb") {
      // A price in the block's asset still says what it is in money the creator thinks in (creator
      // audit P1-5: "40 CKB" read as a price when it was six cents).
      const s = parse(text);
      if (s === null || !viewerPerUnit || !viewer) return null;
      const money = formatLocalMoney((Number(s) / 10 ** ASSET_INFO[asset].decimals) * viewerPerUnit, viewer);
      return `≈ ${money} today`;
    }
    const s = parse(text);
    if (s === null) return null;
    if (asset === "rusd" && unit === "usd") return `= ${formatCkb(s)} RUSD (1 RUSD is 1 US dollar)`;
    return wording.fixedAtPublish ? `≈ ${formatCkb(s)} ${sym} today, fixed when you publish: held money can't follow the rate` : `≈ ${formatCkb(s)} ${sym} today; each payment uses the rate at that moment`;
  }
  const payer = wording.payer ?? "Fans";
  const select = unitOpen || unit !== "ckb" ? (
    <label className="form-field">
      <span>Price in</span>
      {/* Opened on a tap, so moving focus to it is expected. */}
      <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-describedby={unit === "ckb" ? undefined : "price-unit-hint"} autoFocus={unitOpen && !initial?.currency}>
        {["ckb", ...Object.keys(LOCAL_CURRENCIES)].map((c) => <option key={c} value={c}>{c === "ckb" ? `${sym}, what ${payer.toLowerCase()} pay` : `${NAMES[c] ?? c.toUpperCase()} (${c.toUpperCase()})`}</option>)}
      </select>
      {unit !== "ckb" && <span id="price-unit-hint" className="sub">{wording.fixedAtPublish ? `${payer} see your ${code} price and pay the ${sym} it comes to when you publish.` : `${payer} pay today's ${sym} for your ${code} price.`}</span>}
    </label>
  ) : (
    <button type="button" className="link-btn price-unit-open" onClick={() => setUnitOpen(true)} data-testid="price-unit-open">Set the price in yen, dollars or another currency</button>
  );
  return { unit, label, parse, local, initialText, problem, today, select };
}
