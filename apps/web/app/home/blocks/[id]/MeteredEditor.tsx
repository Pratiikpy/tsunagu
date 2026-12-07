"use client";

import { formatCkb, validateBlockTitle, validateMeteredConfig, type MeteredConfig, ASSET_INFO } from "@tsunagu/core";
import type { LocalPricing } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { formatAmount, type AssetId } from "@tsunagu/core";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { uploadChapter } from "@/lib/metered-client";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { sealUnlockKeys } from "@/lib/unlock-client";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { Svg } from "../../../_ui/Svg";
import { usePriceUnit } from "../../../_ui/PriceUnit";

type Props = { id: string; local?: LocalPricing | null; status: "draft" | "live" | "hidden"; title: string; config: Omit<MeteredConfig, "pricePerChapter"> & { pricePerChapter: string }; settings: PocketSettings; rpId: string; asset: AssetId; rusdAvailable: boolean };

const mins = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}`;

/** Pay as you go (design board C_EditMetered): chapters, a price per chapter, a free first taste. */
export function MeteredEditor({ asset: initialAsset, rusdAvailable, id, local, status, title: initialTitle, config, settings, rpId }: Props) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const fmt = (v: bigint) => formatAmount(v, asset);
  const pu = usePriceUnit(local, { ckbExample: "2" }, asset);
  const [price, setPrice] = useState(() => pu.initialText(config.pricePerChapter, "pricePerChapter"));
  const [firstFree, setFirstFree] = useState(config.firstFree);
  const [description, setDescription] = useState(config.description);
  const [chapterTitle, setChapterTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const kit = useRef<CryptoKey | null>(null);
  const chapters = config.chapters;
  const shannons = ((): bigint | null => { return pu.parse(price); })();
  const paidChapters = Math.max(0, chapters.length - (firstFree ? 1 : 0));
  const check = shannons === null ? { ok: false as const, reason: pu.problem } : validateMeteredConfig({ ...config, pricePerChapter: shannons, firstFree, description }, { requireChapters: true }, ASSET_INFO[asset].symbol);
  const titleCheck = validateBlockTitle(title);
  const problem = !titleCheck.ok ? titleCheck.reason : !check.ok ? check.reason : null;

  async function kitKey(): Promise<CryptoKey> {
    if (!kit.current) kit.current = await unlockKitKey(rpId);
    return kit.current;
  }

  async function handleAddChapter() {
    if (!file || !chapterTitle.trim()) { setError("Choose a file and name the chapter"); return; }
    setError(null);
    try {
      // Settings first, so the free first chapter is decided before it uploads.
      if (chapters.length === 0 && shannons !== null) {
        await fetch(`/api/blocks/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, asset, config: { pricePerChapter: shannons.toString(), local: pu.local({ pricePerChapter: price }), firstFree, description } }) });
      }
      setStep("Unlocking your key…");
      const k = await kitKey();
      setStep(`Encrypting ${file.name} on this device…`);
      await uploadChapter(id, file, chapterTitle.trim(), k, firstFree && chapters.length === 0);
      setStep("Getting it ready to sell…");
      const pocket = await getPocket(settings, k, false);
      if (pocket?.channelId) { await pocket.fillHashPool(); await sealUnlockKeys(pocket, k); }
      setStep(null); setFile(null); setChapterTitle("");
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(e instanceof Error ? e.message : "That chapter didn't upload. Try again.");
    }
  }

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || shannons === null) { setError(problem); return; }
    setStep("Saving…"); setError(null);
    const r = await fetch(`/api/blocks/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, asset, status: nextStatus, config: { pricePerChapter: shannons.toString(), local: pu.local({ pricePerChapter: price }), firstFree, description } }) }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    if (!r?.ok) { setStep(null); setError(j.error ?? "That didn't save. Try again."); return; }
    router.push("/home");
    router.refresh();
  }

  return (
    <div className="phone">
      <header className="edit-scene">
        <img src="/art/boardcedittip-1.svg" alt="" />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={EDIT[0]} /></Link>
        <div className="edit-title"><h1 className="display">Pay as you go</h1><span lang="ja">すこしずつ</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        <label className="form-field"><span>Title</span><input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} legend="Listeners pay in" />}
        {pu.select}
        <label className="form-field"><span>Price per chapter ({pu.label})</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        {pu.today(price) && <p className="hint">{pu.today(price)}</p>}
        <div className="card toggles">
          <label><span><strong>First chapter free</strong><span className="sub">{chapters.length ? "Set before the first chapter was added" : "A taste before anyone pays"}</span></span>
            <input type="checkbox" checked={firstFree} disabled={chapters.length > 0} onChange={(e) => setFirstFree(e.target.checked)} /></label>
        </div>
        <label className="form-field"><span>What it&apos;s about (optional)</span><textarea rows={2} maxLength={280} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <section className="card" aria-label="Chapters" style={{ gap: 8 }}>
          <strong>Chapters</strong>
          {chapters.length === 0 && <span className="sub">Add each chapter as its own audio or video file, in order.</span>}
          <ol style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }} data-testid="chapter-list">
            {chapters.map((c, i) => <li key={c.assetId}><span className="kv"><span>{c.title}</span><span className="sub">{mins(c.durationMs)}{i === 0 && config.firstFree ? " · free" : ""}</span></span></li>)}
          </ol>
          <label className="form-field"><span>Chapter {chapters.length + 1} title</span><input value={chapterTitle} maxLength={80} onChange={(e) => setChapterTitle(e.target.value)} /></label>
          <label className="form-field"><span>Chapter {chapters.length + 1} file</span><input type="file" accept="audio/*,video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <button type="button" className="btn second plain" disabled={Boolean(step) || !file || !chapterTitle.trim()} onClick={handleAddChapter}>Add chapter</button>
        </section>
        {shannons !== null && chapters.length > 1 && <p className="hint">{chapters.length} chapters · {fmt(shannons * BigInt(paidChapters))} to hear it all. Listeners see: {fmt(shannons)} a chapter · stop any time.</p>}
        <p className="hint">Each chapter is encrypted on this device and opens only for the listener who paid for it. Opening your pocket keeps chapters ready to sell while you&apos;re away.</p>
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {(error ?? (chapters.length ? problem : null)) && <div className="alert" role="alert">{error ?? problem}</div>}
        <button type="button" className="btn" disabled={Boolean(step) || Boolean(problem)} onClick={() => handleSave("live")}>
          {status === "live" ? "Save pay as you go" : "Save and put it on my page"}<Svg svg={EDIT[2]} />
        </button>
        {status === "live" && <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={() => handleSave("hidden")}>Hide from page</button>}
      </main>
    </div>
  );
}
