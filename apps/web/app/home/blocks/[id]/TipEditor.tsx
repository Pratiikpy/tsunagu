"use client";

import { formatCkb, tipConfigFromJson, validateBlockTitle, validateTipConfig, type LocalPricing } from "@tsunagu/core";
import type { AssetId } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { Svg } from "../../../_ui/Svg";
import { usePriceUnit } from "../../../_ui/PriceUnit";

interface Draft { title: string; amounts: string[]; anyAmount: boolean; messages: boolean; thankYou: string }
type Props = { id: string; status: "draft" | "live" | "hidden"; name: string; initial: Draft; local?: LocalPricing | null; asset: AssetId; rusdAvailable: boolean };

const SLOTS = 4;

/** Edit a tip jar (design board C_EditTip), with a live preview of what fans see. */
export function TipEditor({ id, status, name, initial, local, asset: initialAsset, rusdAvailable }: Props) {
  const router = useRouter();
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const pu = usePriceUnit(local, { noun: "Amounts", ckbExample: "5 or 2.5" }, asset);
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
  const configCheck = config ? validateTipConfig(config) : { ok: false as const, field: "amounts", reason: pu.problem };
  const problem = !titleCheck.ok ? titleCheck.reason : !configCheck.ok ? configCheck.reason : null;

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || !config) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await fetch(`/api/blocks/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, config: { amounts, anyAmount, messages, thankYou, local: valid ? pu.local({ amounts: valid.map((t) => t.text) }) : null }, status: nextStatus, asset }),
    }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    if (!r?.ok) { setBusy(false); setError(j.error ?? "That didn't save. Check your connection and try again."); return; }
    router.push("/home");
    router.refresh();
  }

  async function handleRemove() {
    setBusy(true);
    const r = await fetch(`/api/blocks/${id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) { setBusy(false); setError("That didn't work. Try again."); return; }
    router.push("/home");
    router.refresh();
  }

  return (
    <div className="phone">
      <header className="edit-scene">
        <img src="/art/boardcedittip-1.svg" alt="" />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={EDIT[0]} /></Link>
        <div className="edit-title"><h1 className="display">Tip jar</h1><span lang="ja">おひねり</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        <label className="form-field">
          <span>Block title</span>
          <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
        </label>
        {rusdAvailable && (
          <fieldset className="form-field asset-choice" data-testid="asset-choice">
            <legend>Fans pay in</legend>
            <div className="segmented">
              {(["ckb", "rusd"] as const).map((a) => (
                <label key={a} className={asset === a ? "on" : ""}>
                  <input type="radio" name="asset" value={a} checked={asset === a} onChange={() => setAsset(a)} />
                  {a === "ckb" ? "CKB" : "RUSD"}
                </label>
              ))}
            </div>
            <span className="sub">{asset === "rusd" ? "RUSD is a stablecoin worth one US dollar, so your prices hold their value." : "CKB is the network's own coin; its price moves."}</span>
          </fieldset>
        )}
        {pu.select}
        <fieldset className="form-field">
          <legend>Amounts to offer ({pu.label})</legend>
          <div className="amount-inputs">
            {slots.map((v, i) => (
              <input key={i} aria-label={`Amount ${i + 1}`} inputMode="decimal" placeholder="—" value={v}
                onChange={(e) => setSlots(slots.map((s, j) => (j === i ? e.target.value : s)))} />
            ))}
          </div>
        </fieldset>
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
            <div className="ways">
              {(amounts ?? []).map((a) => <span key={a} className="pill">{formatCkb(BigInt(a))} CKB</span>)}
              {anyAmount && <span className="pill">Your own amount</span>}
            </div>
            {messages && <span className="sub">+ Say something nice</span>}
          </div>
        </div>
        {(error ?? problem) && <div className="alert" role="alert">{error ?? problem}</div>}
        <button type="button" className="btn" disabled={busy || Boolean(problem)} onClick={() => handleSave("live")}>
          {status === "live" ? "Save tip jar" : "Save and put it on my page"}<Svg svg={EDIT[2]} />
        </button>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {status === "live" && <button type="button" className="btn second plain" disabled={busy} onClick={() => handleSave("hidden")}>Hide from page</button>}
          <button type="button" className="btn second plain" disabled={busy} onClick={handleRemove} style={{ gridColumn: status === "live" ? undefined : "1 / -1" }}>Remove</button>
        </div>
        <p className="hint">{name}&apos;s past tips and receipts stay, whatever you change here.</p>
      </main>
    </div>
  );
}
