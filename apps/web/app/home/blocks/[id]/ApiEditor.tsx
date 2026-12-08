"use client";

import { API_SCOPES, validateApiAccessConfig, validateBlockTitle, type ApiScope, ASSET_INFO } from "@tsunagu/core";
import type { LocalPricing } from "@tsunagu/core";
import Link from "next/link";
import { useState } from "react";
import type { AssetId } from "@tsunagu/core";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { Svg } from "../../../_ui/Svg";
import { EditorShell, useEditorExit } from "./EditorShell";
import { usePriceUnit } from "../../../_ui/PriceUnit";

const SCOPE: Record<ApiScope, [string, string]> = {
  catalogue: ["Catalogue", "Names, prices and pay links of what you sell"],
  stock: ["Stock levels", "Updated as orders come in"],
  group_orders: ["Group order progress", "How many joined, time left"],
};

type Props = { id: string; local?: LocalPricing | null; status: "draft" | "live" | "hidden"; title: string; price: string; scopes: ApiScope[]; description: string; address: string; month: { calls: number; /** Earned this month, per asset, ready to show ("12 CKB · 3 RUSD"). */ earned: string }; asset: AssetId; rusdAvailable: boolean; /** Why the asset can no longer change (the block has taken money), or null. */ assetLocked?: string | null;
  /** What apps could read now: shop items, unlocks and live group orders. */ readable: { items: number; unlocks: number; groupOrders: number } };

/** Access for apps and AI agents (design board C_EditApi). */
export function ApiEditor({ readable, asset: initialAsset, rusdAvailable, assetLocked = null, id, local, status, title: initialTitle, price: initialPrice, scopes: initialScopes, description, address, month }: Props) {
  const exit = useEditorExit();
  const [title, setTitle] = useState(initialTitle);
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const pu = usePriceUnit(local, { ckbExample: "0.1", payer: "Apps" }, asset);
  const [price, setPrice] = useState(() => pu.initialText(initialPrice, "pricePerRequest"));
  const [scopes, setScopes] = useState<Set<ApiScope>>(new Set(initialScopes));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const shannons = ((): bigint | null => { return pu.parse(price); })();
  const titleCheck = validateBlockTitle(title);
  const check = shannons === null ? { ok: false as const, reason: pu.problem } : validateApiAccessConfig({ pricePerRequest: shannons, scopes: [...scopes], description }, ASSET_INFO[asset].symbol);
  // Apps pay for what they read: with nothing in the chosen scopes, access can't be turned on (QA area E, finding 4).
  const serves = (scopes.has("catalogue") && readable.items + readable.unlocks > 0) || (scopes.has("stock") && readable.items > 0) || (scopes.has("group_orders") && readable.groupOrders > 0);
  const nothing = serves ? null : "There's nothing for apps to read yet. Put a shop item, an unlock or a group order on your page first, or choose what they can read to match.";
  const problem = !titleCheck.ok ? titleCheck.reason : !check.ok ? check.reason : null;

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || shannons === null) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await fetch(`/api/blocks/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, asset, status: nextStatus, config: { pricePerRequest: shannons.toString(), local: pu.local({ pricePerRequest: price }), scopes: [...scopes], description } }) }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    if (!r?.ok) { setBusy(false); setError(j.error ?? "That didn't save. Try again."); return; }
    exit("saved");
  }

  return (
    <EditorShell art="/art/boardceditapi-1.svg" title="Access for apps" jp="つかうたびに" backIcon={EDIT[0]}>
        <p className="sub" style={{ margin: 0 }}>Apps and AI agents pay a tiny amount for each request, from their own Fiber node.</p>
        <label className="form-field"><span>Title</span><input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} lockedReason={assetLocked} legend="Apps pay in" />}
        {pu.select}
        <label className="form-field"><span>Price per request ({pu.label})</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        {pu.today(price) && <p className="hint">{pu.today(price)}</p>}
        <fieldset className="form-field" style={{ gap: 6 }}>
          <legend>What they can read</legend>
          {API_SCOPES.map((s) => (
            <label key={s} className="choice" style={{ alignItems: "center" }}>
              <input type="checkbox" checked={scopes.has(s)} onChange={(e) => { const n = new Set(scopes); if (e.target.checked) n.add(s); else n.delete(s); setScopes(n); }} />
              <span className="grow"><strong>{SCOPE[s][0]}</strong><span className="sub" style={{ display: "block" }}>{SCOPE[s][1]}</span></span>
            </label>
          ))}
        </fieldset>
        <div className="card" style={{ gap: 6 }}>
          <strong>Address for apps</strong>
          <span className="sub" style={{ overflowWrap: "anywhere" }} data-testid="api-address">{address}</span>
          <button type="button" className="btn second plain small" onClick={() => { void navigator.clipboard.writeText(address).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? "Copied" : "Copy"}</button>
          <span className="sub">A call without payment gets a Fiber invoice (HTTP 402). Paying it and calling again with the payment&apos;s secret returns the data. Each payment buys one request.</span>
        </div>
        <div className="kv" data-testid="api-month"><span>This month</span><strong>{month.calls} request{month.calls === 1 ? "" : "s"} · {month.earned} earned</strong></div>
        <p className="hint">Apps call at any hour, so turn on a <Link href="/helper">helper</Link>: a pocket on a computer you leave on. Without your phone or a helper online, apps are told to try later.</p>
        {(error ?? problem) && <div className="alert" role="alert">{error ?? problem}</div>}
        {!error && !problem && nothing && <div className="alert" role="alert" data-testid="api-nothing">{nothing}</div>}
        <button type="button" className="btn" disabled={busy || Boolean(problem) || Boolean(nothing)} onClick={() => handleSave("live")}>{status === "live" ? "Save access" : "Save and turn it on"}<Svg svg={EDIT[2]} /></button>
        {status === "live" && <button type="button" className="btn second plain" disabled={busy} onClick={() => handleSave("hidden")}>Turn it off</button>}
    </EditorShell>
  );
}
