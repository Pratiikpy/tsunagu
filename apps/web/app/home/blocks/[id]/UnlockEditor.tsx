"use client";

import { UNLOCK_MAX_BYTES, validateBlockTitle, validateUnlockConfig, type UnlockConfig, ASSET_INFO } from "@tsunagu/core";
import type { LocalPricing } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatAmount, type AssetId } from "@tsunagu/core";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { sealUnlockKeys, uploadUnlockFile } from "@/lib/unlock-client";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { ImagePicker } from "../../../_ui/ImagePicker";
import { Svg } from "../../../_ui/Svg";
import { usePriceUnit } from "../../../_ui/PriceUnit";

type Props = { id: string; local?: LocalPricing | null; status: "draft" | "live" | "hidden"; title: string; config: Omit<UnlockConfig, "price"> & { price: string }; settings: PocketSettings; rpId: string; asset: AssetId; rusdAvailable: boolean };

const sizeLabel = (n: number) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * Set up an unlock (design board C_EditUnlock). The file is encrypted in this browser before it is
 * uploaded; Tsunagu stores only ciphertext and cannot open it.
 */
export function UnlockEditor({ asset: initialAsset, rusdAvailable, id, local, status, title: initialTitle, config, settings, rpId }: Props) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const fmt = (v: bigint) => formatAmount(v, asset);
  const pu = usePriceUnit(local, { ckbExample: "5" }, asset);
  const [price, setPrice] = useState(() => pu.initialText(config.price, "price"));
  const [description, setDescription] = useState(config.description);
  const [cover, setCover] = useState<string | null>(config.cover);
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shannons = ((): bigint | null => { return pu.parse(price); })();
  const hasFile = Boolean(config.assetId || file);
  const titleCheck = validateBlockTitle(title);
  const check = shannons === null ? { ok: false as const, reason: pu.problem }
    : validateUnlockConfig({ ...config, price: shannons, description, assetId: hasFile ? "pending" : null, bytes: file?.size ?? config.bytes }, { requireFile: true }, ASSET_INFO[asset].symbol);
  const problem = !titleCheck.ok ? titleCheck.reason : !check.ok ? check.reason : null;

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || shannons === null) { setError(problem); return; }
    setError(null);
    try {
      if (file) {
        setStep("Unlocking your key…");
        const kitKey = await unlockKitKey(rpId);
        const pocket = await getPocket(settings, kitKey, false);
        if (!pocket?.channelId) throw new Error("Set up your pocket first: that is where unlocks are paid.");
        setStep(`Encrypting ${file.name} on this device…`);
        await uploadUnlockFile(id, file, kitKey);
        setStep("Getting it ready to sell…");
        await pocket.fillHashPool();
        await sealUnlockKeys(pocket, kitKey);
      }
      setStep("Saving…");
      const r = await fetch(`/api/blocks/${id}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, asset, config: { price: shannons.toString(), description, cover, local: pu.local({ price }) }, status: nextStatus }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "That didn't save. Try again.");
      router.push("/home");
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
  }

  async function handleRemove() {
    setStep("Removing…");
    const r = await fetch(`/api/blocks/${id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) { setStep(null); setError("That didn't work. Try again."); return; }
    router.push("/home");
    router.refresh();
  }

  return (
    <div className="phone">
      <header className="edit-scene">
        <img src="/art/boardcedittip-1.svg" alt="" />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={EDIT[0]} /></Link>
        <div className="edit-title"><h1 className="display">Unlock</h1><span lang="ja">ひらく</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        <label className="form-field">
          <span>File fans unlock</span>
          <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <span className="sub" data-testid="unlock-file">
            {file ? `${file.name} · ${sizeLabel(file.size)}${file.size > UNLOCK_MAX_BYTES ? " · too big (100 MB at most)" : ""}`
              : config.assetId ? `${config.fileName} · ${sizeLabel(config.bytes)} · uploaded` : "A video, photo, audio or any file, up to 100 MB"}
          </span>
        </label>
        <label className="form-field"><span>Title</span><input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} legend="Buyers pay in" />}
        {pu.select}
        <label className="form-field"><span>Price ({pu.label})</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        {pu.today(price) && <p className="hint">{pu.today(price)}</p>}
        <label className="form-field"><span>What fans get (optional)</span>
          <textarea rows={2} maxLength={280} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <ImagePicker label="Cover (optional)" blur value={cover} onChange={setCover} testId="unlock-cover"
          hint="A teaser for your page. It is blurred on this phone before upload, so nobody sees it clearly." />
        <div className="card" style={{ gap: 6 }}>
          <strong>Opens the moment it&apos;s paid.</strong>
          <span className="sub">It is encrypted on this device before it leaves. Nobody can open it without paying, Tsunagu included.</span>
          <span className="sub">Fans can buy while you&apos;re away for as long as your pocket has ready payment slots; opening your pocket tops them up.</span>
        </div>
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {(error ?? (file || config.assetId ? problem : null)) && <div className="alert" role="alert">{error ?? problem}</div>}
        <button type="button" className="btn" disabled={Boolean(step) || Boolean(problem)} onClick={() => handleSave("live")}>
          {status === "live" ? "Save unlock" : "Save and put it on my page"}<Svg svg={EDIT[2]} />
        </button>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {status === "live" && <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={() => handleSave("hidden")}>Hide from page</button>}
          <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={handleRemove} style={{ gridColumn: status === "live" ? undefined : "1 / -1" }}>Remove</button>
        </div>
      </main>
    </div>
  );
}
