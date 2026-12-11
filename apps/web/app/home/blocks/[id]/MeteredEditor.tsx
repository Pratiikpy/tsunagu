"use client";

import { validateBlockTitle, validateMeteredConfig, type MeteredConfig, ASSET_INFO, unwrapForCreator } from "@tsunagu/core";
import type { LocalPricing } from "@tsunagu/core";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { formatAmount, type AssetId } from "@tsunagu/core";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { uploadChapter } from "@/lib/metered-client";
import { friendlyError, PersonError } from "@/lib/person-error";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { sealUnlockKeys } from "@/lib/unlock-client";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { Svg } from "../../../_ui/Svg";
import { EditorShell, useEditorExit } from "./EditorShell";
import { FilePicker } from "../../../_ui/FilePicker";
import { useBlockSave } from "./blockSave";
import { usePriceUnit } from "../../../_ui/PriceUnit";

type Props = {
  id: string; version: string; local?: LocalPricing | null; status: "draft" | "live" | "hidden"; title: string; config: Omit<MeteredConfig, "pricePerChapter"> & { pricePerChapter: string };
  settings: PocketSettings; rpId: string; asset: AssetId; rusdAvailable: boolean; /** Why the asset can no longer change (the block has taken money), or null. */ assetLocked?: string | null;
  /** Chapter 1's key, sealed for the creator: her device opens it to make chapter 1 free later. */
  firstChapterWrap: string | null;
};

const mins = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}`;
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * Pay as you go (design board C_EditMetered): chapters, a price per chapter, a free first taste.
 * A chapter filled in but not yet added is added by Save too, so nothing typed is lost; the free
 * first chapter can be switched either way at any time.
 */
export function MeteredEditor({ asset: initialAsset, rusdAvailable, assetLocked = null, id, version, local, status, title: initialTitle, config, settings, rpId, firstChapterWrap }: Props) {
  const router = useRouter();
  const exit = useEditorExit();
  const blockSave = useBlockSave(id, version);
  const [title, setTitle] = useState(initialTitle);
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const fmt = (v: bigint) => formatAmount(v, asset);
  const pu = usePriceUnit(local, { ckbExample: "2" }, asset);
  const [price, setPrice] = useState(() => pu.initialText(config.pricePerChapter, "pricePerChapter"));
  const [firstFree, setFirstFree] = useState(config.firstFree);
  const [description, setDescription] = useState(config.description);
  const [chapterTitle, setChapterTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileInput, setFileInput] = useState(0);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const kit = useRef<CryptoKey | null>(null);
  const chapters = config.chapters;
  const pendingTitle = chapterTitle.trim();
  /** Chapter N is filled in (title and file) but not added yet. */
  const pendingReady = Boolean(pendingTitle && file);
  /** Only one half of chapter N is filled in. */
  const pendingHalf = Boolean(pendingTitle) !== Boolean(file);
  const shannons = ((): bigint | null => { return pu.parse(price); })();
  const counted = [...chapters, ...(pendingReady ? [{ assetId: "pending", title: pendingTitle, durationMs: 0, bytes: 0 }] : [])];
  const paidChapters = Math.max(0, counted.length - (firstFree ? 1 : 0));
  const check = shannons === null ? { ok: false as const, reason: pu.problem } : validateMeteredConfig({ ...config, chapters: counted, pricePerChapter: shannons, firstFree, description }, { requireChapters: true }, ASSET_INFO[asset].symbol);
  const titleCheck = validateBlockTitle(title);
  const problem = !titleCheck.ok ? titleCheck.reason
    : pendingHalf ? `Chapter ${chapters.length + 1} needs a title and a file. Add the other, or clear it.`
    : !check.ok ? check.reason : null;
  const freeChanged = chapters.length > 0 && firstFree !== config.firstFree;

  async function kitKey(): Promise<CryptoKey> {
    if (!kit.current) kit.current = await unlockKitKey(rpId);
    return kit.current;
  }

  /** Keep every paid chapter ready to sell while she is away: her pocket seals their keys. */
  async function sealForSale(k: CryptoKey) {
    const pocket = await getPocket(settings, k, false);
    if (pocket?.channelId) { await pocket.fillHashPool(); await sealUnlockKeys(pocket, k); }
  }

  /** Upload chapter N as filled in. Throws, with a sentence for the creator, if it can't. */
  async function addPendingChapter() {
    if (!file || !pendingTitle) throw new PersonError("Choose a file and name the chapter");
    // Settings first, so the free first chapter is decided before it uploads.
    if (chapters.length === 0 && shannons !== null) {
      const r = await blockSave.save({ title, asset, config: { pricePerChapter: shannons.toString(), local: pu.local({ pricePerChapter: price }), firstFree, description } });
      if (!r.ok) throw new PersonError(r.error);
    }
    setStep("Unlocking your key…");
    const k = await kitKey();
    setStep(`Encrypting ${file.name} on this device…`);
    blockSave.carryOn((await uploadChapter(id, file, pendingTitle, k, firstFree && chapters.length === 0)).version);
    setStep("Getting it ready to sell…");
    await sealForSale(k);
    setFile(null); setChapterTitle(""); setFileInput((n) => n + 1);
  }

  async function handleAddChapter() {
    setError(null);
    try {
      await addPendingChapter();
      setStep(null);
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That chapter didn't upload. Try again."));
    }
  }

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || shannons === null) { setError(problem); return; }
    setError(null);
    try {
      // A chapter filled in but not added yet goes up first: Save never drops what was typed.
      if (pendingReady) await addPendingChapter();
      // Making chapter 1 free publishes its key, which only this creator's device can open.
      let freeKey: string | undefined;
      if (freeChanged && firstFree) {
        if (!firstChapterWrap) throw new PersonError("Chapter 1 was uploaded before keys were kept for you, so it can't be made free. Add it again as a new story.");
        setStep("Unlocking your key…");
        freeKey = b64url(await unwrapForCreator(await kitKey(), firstChapterWrap));
      }
      setStep("Saving…");
      const r = await blockSave.save({ title, asset, status: nextStatus, config: { pricePerChapter: shannons.toString(), local: pu.local({ pricePerChapter: price }), firstFree, description, ...(freeKey ? { freeKey } : {}) } });
      if (!r.ok) { setStep(null); setError(r.error); return; }
      // Chapter 1 now costs money: seal its key for buyers, as for every paid chapter.
      if (freeChanged && !firstFree) { setStep("Getting chapter 1 ready to sell…"); await sealForSale(await kitKey()); }
      exit("saved");
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't save. Try again."));
      router.refresh();
    }
  }

  const freeNote = chapters.length === 0 ? "A taste before anyone pays. You can change this later."
    : firstFree ? "Chapter 1 plays for anyone. Turn off to charge for it from now on."
    : "Every chapter costs the same. Turn on to let anyone play chapter 1.";

  return (
    <EditorShell art="/art/boardceditmetered-1.svg" title="Pay as you go" jp="すこしずつ" backIcon={EDIT[0]} onPage={status === "live"}>
        <label className="form-field"><span>Title</span><input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} lockedReason={assetLocked} legend="Listeners pay in" />}
        {pu.select}
        <label className="form-field"><span>Price per chapter ({pu.label})</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        {pu.today(price) && <p className="hint">{pu.today(price)}</p>}
        <div className="card toggles">
          <label><span><strong>First chapter free</strong><span className="sub" data-testid="free-note">{freeNote}</span></span>
            <input type="checkbox" checked={firstFree} onChange={(e) => setFirstFree(e.target.checked)} /></label>
        </div>
        {freeChanged && <p className="hint" role="status">{firstFree ? "Saving makes chapter 1 free for everyone." : "Saving makes chapter 1 paid from now on. People who already played it free keep it."}</p>}
        <label className="form-field"><span>What it&apos;s about (optional)</span><textarea rows={2} maxLength={280} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <section className="card" aria-label="Chapters" style={{ gap: 8 }}>
          <strong>Chapters</strong>
          {chapters.length === 0 && <span className="sub">Add each chapter as its own audio or video file, in order.</span>}
          <ol style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }} data-testid="chapter-list">
            {chapters.map((c, i) => <li key={c.assetId}><span className="kv"><span>{c.title}</span><span className="sub">{mins(c.durationMs)}{i === 0 && config.firstFree ? " · free" : ""}</span></span></li>)}
          </ol>
          <label className="form-field"><span>Chapter {chapters.length + 1} title</span><input value={chapterTitle} maxLength={80} onChange={(e) => setChapterTitle(e.target.value)} /></label>
          <FilePicker label={`Chapter ${chapters.length + 1} file`} accept="audio/*,video/*" resetKey={fileInput} onFile={setFile}
            chosen={file ? file.name : null} detail={file ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : "An audio or video file"} />
          <button type="button" className="btn second plain" disabled={Boolean(step) || !pendingReady} onClick={handleAddChapter}>Add chapter</button>
          {pendingReady && <span className="sub" data-testid="pending-chapter">Not added yet. Add it now, or Save adds it for you.</span>}
        </section>
        {shannons !== null && counted.length > 1 && <p className="hint">{counted.length} chapters · {fmt(shannons * BigInt(paidChapters))} to hear it all. Listeners see: {fmt(shannons)} a chapter · stop any time.</p>}
        <p className="hint">Each chapter is encrypted on this device and opens only for the listener who paid for it. Opening your pocket keeps chapters ready to sell while you&apos;re away.</p>
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {(error ?? (counted.length || pendingHalf ? problem : null)) && <div className="alert" role="alert">{error ?? problem}</div>}
        <button type="button" className="btn" disabled={Boolean(step) || Boolean(problem)} onClick={() => handleSave("live")}>
          {status === "live" ? "Save pay as you go" : "Save and put it on my page"}<Svg svg={EDIT[2]} />
        </button>
        {status === "live" && <button type="button" className="btn second plain" disabled={Boolean(step) || Boolean(problem)} onClick={() => handleSave("hidden")}>Hide from page</button>}
    </EditorShell>
  );
}
