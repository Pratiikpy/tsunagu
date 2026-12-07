"use client";

import { MEMBERSHIP_MAX_PERKS, validateBlockTitle, validateMembershipConfig, ASSET_INFO } from "@tsunagu/core";
import type { LocalPricing } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatAmount, type AssetId } from "@tsunagu/core";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { Svg } from "../../../_ui/Svg";
import { usePriceUnit } from "../../../_ui/PriceUnit";

type Props = { id: string; local?: LocalPricing | null; status: "draft" | "live" | "hidden"; title: string; price: string; perks: string[]; description: string; members: number; asset: AssetId; rusdAvailable: boolean };

/** Set up a membership (design board C_EditClub). */
export function ClubEditor({ asset: initialAsset, rusdAvailable, id, local, status, title: initialTitle, price: initialPrice, perks: initialPerks, description: initialDescription, members }: Props) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const fmt = (v: bigint) => formatAmount(v, asset);
  const pu = usePriceUnit(local, { ckbExample: "10" }, asset);
  const [price, setPrice] = useState(() => pu.initialText(initialPrice, "price"));
  const [perks, setPerks] = useState(initialPerks.length ? initialPerks : [""]);
  const [description, setDescription] = useState(initialDescription);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shannons = ((): bigint | null => { return pu.parse(price); })();
  const clean = perks.map((p) => p.trim()).filter(Boolean);
  const titleCheck = validateBlockTitle(title);
  const check = shannons === null ? { ok: false as const, reason: pu.problem } : validateMembershipConfig({ price: shannons, perks: clean, description }, ASSET_INFO[asset].symbol);
  const problem = !titleCheck.ok ? titleCheck.reason : !check.ok ? check.reason : null;

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || shannons === null) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await fetch(`/api/blocks/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, asset, status: nextStatus, config: { price: shannons.toString(), perks: clean, description: description.trim(), local: pu.local({ price }) } }),
    }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    if (!r?.ok) { setBusy(false); setError(j.error ?? "That didn't save. Try again."); return; }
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
        <div className="edit-title"><h1 className="display">Membership</h1><span lang="ja">なかま</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        <label className="form-field"><span>Club name</span><input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} legend="Members pay in" />}
        {pu.select}
        <label className="form-field"><span>Monthly price ({pu.label})</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        {pu.today(price) && <p className="hint">{pu.today(price)}</p>}
        <span className="sub" data-testid="club-members">{members} member{members === 1 ? "" : "s"} now</span>
        <fieldset className="form-field" style={{ gap: 8 }}>
          <legend>What members get</legend>
          {perks.map((p, i) => (
            <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input aria-label={`Perk ${i + 1}`} value={p} maxLength={100} style={{ flex: 1 }} onChange={(e) => setPerks(perks.map((x, j) => (j === i ? e.target.value : x)))} />
              {perks.length > 1 && <button type="button" className="btn second plain small" onClick={() => setPerks(perks.filter((_, j) => j !== i))}>Remove</button>}
            </div>
          ))}
          {perks.length < MEMBERSHIP_MAX_PERKS && <button type="button" className="btn second plain small" onClick={() => setPerks([...perks, ""])}>Add a perk</button>}
        </fieldset>
        <label className="form-field"><span>A few words for new members (optional)</span><textarea rows={2} maxLength={280} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <div className="card" style={{ gap: 6 }}>
          <strong>Members approve each month.</strong>
          <span className="sub">There is no automatic charge: renewal opens three days before each month ends, and they renew with one tap. If they skip a month, their perks pause after three days.</span>
        </div>
        {(error ?? problem) && <div className="alert" role="alert">{error ?? problem}</div>}
        <button type="button" className="btn" disabled={busy || Boolean(problem)} onClick={() => handleSave("live")}>
          {status === "live" ? "Save membership" : "Save and put it on my page"}<Svg svg={EDIT[2]} />
        </button>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {status === "live" && <button type="button" className="btn second plain" disabled={busy} onClick={() => handleSave("hidden")}>Hide from page</button>}
          <button type="button" className="btn second plain" disabled={busy} onClick={handleRemove} style={{ gridColumn: status === "live" ? undefined : "1 / -1" }}>Remove</button>
        </div>
      </main>
    </div>
  );
}
