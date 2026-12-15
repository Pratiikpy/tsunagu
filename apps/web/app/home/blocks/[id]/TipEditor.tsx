"use client";

import { formatLocalMinor, formatLocalMoney, formatPrice, tipConfigFromJson, validateBlockTitle, validateTipConfig, type LocalPricing, ASSET_INFO } from "@tsunagu/core";
import type { AssetId } from "@tsunagu/core";
import { useState } from "react";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { Svg } from "../../../_ui/Svg";
import { EditorShell, useEditorExit } from "./EditorShell";
import { RemoveBlock, useBlockSave } from "./blockSave";
import { usePriceUnit } from "../../../_ui/PriceUnit";
import { LocalPrice } from "../../../_ui/LocalPrice";

interface Draft { title: string; amounts: string[]; anyAmount: boolean; messages: boolean; thankYou: string }
type Props = { id: string; version: string; status: "draft" | "live" | "hidden"; initial: Draft; local?: LocalPricing | null; asset: AssetId; rusdAvailable: boolean; /** Why the asset can no longer change (the block has taken money), or null. */ assetLocked?: string | null };

const SLOTS = 4;

/** Edit a tip jar (design board C_EditTip), with a live preview of what fans see. */
export function TipEditor({ id, version, status, initial, local, asset: initialAsset, rusdAvailable, assetLocked = null }: Props) {
  const exit = useEditorExit();
  const blockSave = useBlockSave(id, version);
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const pu = usePriceUnit(local, { noun: "Amounts", ckbExample: "5 or 2.5", payer: "Fans" }, asset);
  const [title, setTitle] = useState(initial.title);
  const [slots, setSlots] = useState<string[]>(() => Array.from({ length: SLOTS }, (_, i) => (initial.amounts[i] ? pu.initialText(initial.amounts[i] as string, "amounts", i) : "")));
  const [anyAmount, setAnyAmount] = useState(initial.anyAmount);
  const [messages, setMessages] = useState(initial.messages);
  const [thankYou, setThankYou] = useState(initial.thankYou);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filled = slots.map((s) => s.trim()).filter(Boolean);
  // Typed amounts (CKB, or the chosen currency at today's rate), smallest first, with their text.
  const typed = filled.map((text) => ({ text, shannons: pu.parse(text) }));
  const valid = typed.every((t) => t.shannons !== null) ? [...typed].sort((a, b) => ((a.shannons as bigint) < (b.shannons as bigint) ? -1 : 1)) : null;
  const amounts = valid ? valid.map((t) => (t.shannons as bigint).toString()) : null;
  const config = amounts ? tipConfigFromJson({ amounts, anyAmount, messages, thankYou }) : null;
  const titleCheck = validateBlockTitle(title);
  const configCheck = config ? validateTipConfig(config, ASSET_INFO[asset].symbol) : { ok: false as const, field: "amounts", reason: pu.problem };
  const problem = !titleCheck.ok ? titleCheck.reason : !configCheck.ok ? configCheck.reason : null;
  const localSaved = valid ? pu.local({ amounts: valid.map((t) => t.text) }) : null;
  const localMinor = localSaved?.fields.amounts;
  const localPrices = localSaved && Array.isArray(localMinor)
    ? localMinor.map((m) => formatLocalMoney(Number(formatLocalMinor(BigInt(m), localSaved.currency)), localSaved.currency, "en-US")).join(" · ") : null;

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || !config) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await blockSave.save({ title, config: { amounts, anyAmount, messages, thankYou, local: localSaved }, status: nextStatus, asset });
    if (!r.ok) { setBusy(false); setError(r.error); return; }
    exit("saved");
  }


  return (
    <EditorShell art="/art/boardcedittip-1.svg" title="Tip jar" jp="おひねり" backIcon={EDIT[0]} onPage={status === "live"}>
        <label className="form-field">
          <span>Block title</span>
          <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
        </label>
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} lockedReason={assetLocked} />}
        <fieldset className="form-field">
          <legend>Amounts to offer ({pu.label})</legend>
          <div className="amount-inputs">
            {slots.map((v, i) => (
              <input key={i} aria-label={`Amount ${i + 1}`} inputMode="decimal" placeholder="—" value={v}
                onChange={(e) => setSlots(slots.map((s, j) => (j === i ? e.target.value : s)))} />
            ))}
          </div>
        </fieldset>
        {pu.select}
        <div className="card toggles">
          <label><span><strong>Any amount</strong><span className="sub">Fans can type their own</span></span>
            <input type="checkbox" checked={anyAmount} onChange={(e) => setAnyAmount(e.target.checked)} /></label>
          <label><span><strong>Messages with tips</strong><span className="sub">Shown on your thank-you wall</span></span>
            <input type="checkbox" checked={messages} onChange={(e) => setMessages(e.target.checked)} /></label>
        </div>
        <label className="form-field">
          <span>Thank-you note</span>
          <textarea rows={2} maxLength={280} value={thankYou} onChange={(e) => setThankYou(e.target.value)} />
        </label>
        <div className="preview" aria-label="What fans see">
          <span className="sub" style={{ display: "flex", alignItems: "center", gap: 6 }}><Svg svg={EDIT[1]} />What fans see</span>
          <div className="card" style={{ gap: 8 }}>
            <strong className="display" style={{ fontSize: 15 }}>{title || "Untitled"}</strong>
            {/* As the treat sheet shows them: today's amount in the block's asset, rounded as fans
                read it, with her own prices beside them (QA area B: a peso jar showed stale pills). */}
            <div className="ways" data-testid="tip-preview-amounts">
              {(amounts ?? []).map((a, i) => <span key={i} className="tip-preview-amount"><span className="pill">{formatPrice(BigInt(a), asset)}</span><LocalPrice shannons={a} asset={asset} /></span>)}
              {anyAmount && <span className="pill">Your own amount</span>}
            </div>
            {localPrices && <span className="sub" data-testid="tip-preview-local">You price these at {localPrices}; fans pay that in {ASSET_INFO[asset].symbol} at the rate of the moment.</span>}
            {messages && <span className="sub">+ Say something nice</span>}
          </div>
        </div>
        {(error ?? problem) && <div className="alert" role="alert">{error ?? problem}</div>}
        <button type="button" className="btn" disabled={busy || Boolean(problem)} onClick={() => handleSave("live")}>
          {status === "live" ? "Save tip jar" : "Save and put it on my page"}<Svg svg={EDIT[2]} />
        </button>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {status === "live" && <button type="button" className="btn second plain" disabled={busy} onClick={() => handleSave("hidden")}>Hide from page</button>}
          <RemoveBlock id={id} title={title} disabled={busy} style={{ gridColumn: status === "live" ? undefined : "1 / -1" }} onRemoved={() => exit("removed")} onError={setError} />
        </div>
        <p className="hint">Your past tips and receipts stay, whatever you change here.</p>
    </EditorShell>
  );
}
