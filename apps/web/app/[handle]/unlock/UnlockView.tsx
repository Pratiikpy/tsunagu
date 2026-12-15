"use client";

import { formatAmount, type AssetId, type UnlockKind } from "@tsunagu/core";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Pocket } from "@tsunagu/pocket";
import { getPocket, pocketNow, spendable, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { PaymentFailed } from "../../_ui/PaymentFailed";
import { WaitingNotice } from "../../_ui/WaitingNotice";
import { buyUnlock, openLightningUnlock, openUnlock, rememberedLightningPurchase, rememberLightningPurchase, type LightningPurchase } from "@/lib/unlock-client";
import { LightningCheckout, type LightningView } from "../../_ui/LightningCheckout";
import { Svg } from "../../_ui/Svg";
import { friendlyError, PersonError } from "@/lib/person-error";
import { isNoPocket, NoPocketError } from "@/lib/no-pocket";
import { SetUpPocket } from "../../_ui/SetUpPocket";
import { PayFooter } from "../../_ui/PayFooter";

const icon = (size: number, d: string, w = 2.4) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const BACK = icon(19, '<path d="M15 5l-7 7 7 7"/>', 2.8);
const PLAY = icon(30, '<path d="M8 5l11 7-11 7z"/>', 2.6);
const PHOTO = icon(30, '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>', 2.4);
const FILE_BADGE = icon(30, '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/>', 2.4);
const PLAY_SMALL = icon(15, '<path d="M8 5l11 7-11 7z"/>');
const LOCK = icon(18, '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>');
const HEART = icon(15, '<path d="M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z"/>');
const FILE = icon(40, '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/>', 2);
const FILE_SMALL = icon(15, '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/>');

type Props = {
  handle: string; name: string; blockId: string; title: string; description: string; cover: string | null; price: string; kind: UnlockKind; fileName: string; bytes: number;
  signedIn: boolean;
  /** Signed in with a pocket somewhere: without one, setting it up is the main action (F-3). */
  hasPocket?: boolean; isCreator: boolean; paid: boolean; settings: PocketSettings; rpId: string;
  /** What the price is in. */
  asset: AssetId;
  /** The creator can receive Lightning payments now: anyone may unlock from a Lightning wallet, no sign-up. */
  lightning?: boolean;
  /** Lightning isn't offered because the price is under its floor (ADR-112): the line that says so. */
  lightningFloor?: { min: string; line: string } | null;
  /** The buyer's receipt for this purchase, where it can be kept on chain (PLAN 10.4). */
  receipt?: string | null;
};

const KIND_LABEL: Record<UnlockKind, string> = { video: "Video", audio: "Audio", image: "Photo", file: "File" };
const sizeLabel = (n: number) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** How much of a text file is shown in the page; the whole file is always in Save. */
const TEXT_PREVIEW_CHARS = 20_000;
const RECEIPT_TRIES = 10;
const RECEIPT_WAIT_MS = 1500;

/** Pay, then the file opens in this browser: the key comes from the payment's own secret. */
export function UnlockView({ asset, handle, name, blockId, title, description, cover, price, kind, fileName, bytes, signedIn, hasPocket = true, isCreator, paid: wasPaid, settings, rpId, lightning = false, receipt = null, lightningFloor = null }: Props) {
  const [paid, setPaid] = useState(wasPaid);
  const [opened, setOpened] = useState<{ url: string; mime: string; fileName: string } | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The hub read the payment as failed: the F_Failed screen, with what the pocket holds now. */
  const [failed, setFailed] = useState<{ pocketNow: bigint | null } | null>(null);
  /** Paid, but not landed yet (her pocket is away): followed here until it lands or comes back. */
  const [pending, setPending] = useState<{ id: string; paymentHash: string } | null>(null);
  /** The pocket that paid, kept so the payment's outcome is read without asking for the passkey again. */
  const payingPocket = useRef<Pocket | null>(null);
  const cost = formatAmount(BigInt(price), asset);
  useEffect(() => () => { if (opened) URL.revokeObjectURL(opened.url); }, [opened]);
  /** Paid on this visit: the opened screen celebrates it (visual audit P2 #8). */
  const [justPaid, setJustPaid] = useState(false);
  /** The receipt of a payment made here, read once the server has written it, so its link shows at once. */
  const [paidReceipt, setPaidReceipt] = useState<string | null>(null);
  /** A text file's words, shown in the page instead of only offered as a download. */
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!opened || !opened.mime.startsWith("text/")) { setText(null); return; }
    void fetch(opened.url).then((r) => r.text()).then((t) => { if (live) setText(t.slice(0, TEXT_PREVIEW_CHARS)); }, () => undefined);
    return () => { live = false; };
  }, [opened]);

  /** The receipt is written as the payment settles: ask for it a few times, then stop quietly. */
  async function readReceipt(requestId: string) {
    for (let i = 0; i < RECEIPT_TRIES; i++) {
      const j = (await fetch(`/api/payment-requests/${requestId}`).then((r) => r.json()).catch(() => null)) as { receipt?: string | null } | null;
      if (j?.receipt) { setPaidReceipt(j.receipt); return; }
      await new Promise((res) => setTimeout(res, RECEIPT_WAIT_MS));
    }
  }

  /** Unlocking with Bitcoin Lightning (PLAN 10.1), with no pocket. */
  const [withLightning, setWithLightning] = useState(false);
  /** A Lightning purchase this browser kept: the fan has no account, so the browser is where it lives. */
  const [lnPurchase, setLnPurchase] = useState<LightningPurchase | null>(null);
  /** Whether this browser could keep it (private windows can't): the page says so instead of promising. */
  const [kept, setKept] = useState(true);
  useEffect(() => {
    const p = rememberedLightningPurchase(blockId);
    if (p) { setLnPurchase(p); setPaid(true); }
  }, [blockId]);

  async function openLightning(p: LightningPurchase) {
    setError(null);
    try {
      setStep("Opening…");
      setOpened(await openLightningUnlock(p.paymentHash, p.unlock));
      setStep(null);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't open. Try again."));
    }
  }

  /** Paid with Lightning: kept in this browser, then the file opens here from the payment's secret. */
  async function onLightningPaid(view: LightningView) {
    setPaid(true);
    setWithLightning(false);
    if (!view.unlock) { setError("Paid. The file's key isn't ready yet: reload this page in a moment to open it."); return; }
    const p: LightningPurchase = { paymentHash: view.paymentHash, unlock: view.unlock, receipt: view.receipt };
    setKept(rememberLightningPurchase(blockId, p));
    setLnPurchase(p);
    await openLightning(p);
  }

  const pocketLoader = () => unlockKitKey(rpId).then((k) => getPocket(settings, k, false));

  async function handleBuy() {
    setError(null);
    try {
      setStep("Unlocking your pocket: approve with your face, fingerprint or screen lock…");
      const pocket = await pocketLoader();
      if (!pocket?.channelId || (await pocket.isClosed())) throw new NoPocketError();
      const have = await spendable(pocket, asset);
      if (have < BigInt(price)) throw new PersonError(`Your pocket has ${formatAmount(have, asset)} ready; this needs ${formatAmount(BigInt(price), asset)}. ${asset === "ckb" ? "Add money" : "Add RUSD"} first.`);
      setStep(`Paying ${cost}…`);
      const r = await buyUnlock(pocket, blockId);
      if (r.status === "Failed") {
        setStep(null);
        setFailed({ pocketNow: await pocketNow(pocket, asset) });
        return;
      }
      if (r.status !== "Success") {
        setStep(null);
        payingPocket.current = pocket;
        setPending({ id: r.id, paymentHash: r.paymentHash });
        return;
      }
      setPaid(true);
      setJustPaid(true);
      void readReceipt(r.id);
      setStep("Opening…");
      setOpened(await openUnlock(blockId, async () => pocket, { id: r.id, paymentHash: r.paymentHash }));
      setStep(null);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  /** The followed payment landed: open it, or it came back: the failed screen. */
  async function onPendingFinal(outcome: "paid" | "returned") {
    const was = pending;
    setPending(null);
    const pocket = payingPocket.current;
    if (outcome === "returned") {
      setFailed({ pocketNow: pocket ? await pocketNow(pocket, asset) : null });
      return;
    }
    setPaid(true);
    setJustPaid(true);
    if (was) void readReceipt(was.id);
    setError(null);
    try {
      setStep("Opening…");
      setOpened(await openUnlock(blockId, pocket ? async () => pocket : pocketLoader, was ?? undefined));
      setStep(null);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't open. Try again."));
    }
  }

  async function handleOpen() {
    setError(null);
    try {
      setStep("Opening…");
      setOpened(await openUnlock(blockId, pocketLoader));
      setStep(null);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't open. Try again."));
    }
  }

  if (failed) {
    return <PaymentFailed name={name} handle={handle} amount={cost} pocketNow={failed.pocketNow === null ? null : formatAmount(failed.pocketNow, asset)}
      retryLabel={`Try again: pay ${cost}`} onRetry={() => { setFailed(null); void handleBuy(); }} testId="unlock-failed" />;
  }

  const media = opened ? (
    <div className="unlock-frame" data-testid="unlock-opened">
      {opened.mime.startsWith("video/") && <video src={opened.url} controls playsInline />}
      {opened.mime.startsWith("audio/") && <><img src={cover ? `/api/images/${cover}` : "/art/boardv3unlock-2.svg"} alt="" /><audio src={opened.url} controls /></>}
      {opened.mime.startsWith("image/") && <img src={opened.url} alt={title} />}
      {opened.mime.startsWith("text/") && text !== null && <pre className="unlock-text" data-testid="unlock-text">{text}</pre>}
      {!/^(video|audio|image|text)\//.test(opened.mime) && <div className="unlock-file"><Svg svg={FILE} /><strong>{opened.fileName}</strong><span className="sub">{sizeLabel(bytes)}</span></div>}
    </div>
  ) : (
    <div className="unlock-frame" data-testid={cover ? "unlock-cover-view" : undefined}>
      <img src={cover ? `/api/images/${cover}` : "/art/boardv3unlock-2.svg"} alt="" />
      <span className="unlock-badge" aria-hidden="true"><Svg svg={kind === "video" || kind === "audio" ? PLAY : kind === "image" ? PHOTO : FILE_BADGE} />{!paid && <span className="unlock-lock"><Svg svg={LOCK} /></span>}</span>
      <span className="pill unlock-state">{paid ? "Unlocked 開封" : "Locked 限定"}</span>
    </div>
  );

  return (
    <>
      <header className="unlock-head">
        <img className="scene-pattern-art" src="/art/boardv3unlock-1.svg" alt="" />
        <Link href={`/${handle}`} aria-label={`Back to ${name}'s page`} className="round-btn press top-left"><Svg svg={BACK} /></Link>
        <span className="unlock-from">from {name}</span>
        <span lang="ja" aria-hidden="true" className="tate-tag display">{paid || opened ? "開封" : "限定"}</span>
      </header>
      <main className="status-body unlock-body">
        {media}
        {opened && justPaid && (
          <div className="unlock-paid" data-testid="unlock-paid">
            <div className="hanko inline" aria-hidden="true"><span className="display">Paid</span><span lang="ja">支払済</span></div>
            <div><strong className="display">It&apos;s yours!</strong><span className="sub">Opened right here. Every unlock goes straight to {name}.</span></div>
          </div>
        )}
        <div>
          <h1 className="display status-title" style={{ paddingRight: 0 }}>{title}</h1>
          <p className="status-sub" style={{ marginTop: 4 }}>{KIND_LABEL[kind]} · {sizeLabel(bytes)} · from {name}</p>
        </div>
        {description && <p style={{ margin: 0, fontWeight: 700, lineHeight: 1.45 }}>{description}</p>}
        {opened ? (
          <>
            <a href={opened.url} download={opened.fileName} className="btn second plain" data-testid="unlock-download">Save {opened.fileName}</a>
            <p className="hint">{lnPurchase && !kept
              ? "This browser can't keep it (a private window?), so save the file now. The receipt below proves you paid."
              : "Yours to open again here any time: it opens with the pocket you paid from, on this device. Save a copy to keep it anywhere else."}</p>
          </>
        ) : (
          <ul className="unlock-points">
            <li><span className="dot-icon fuji"><Svg svg={PLAY_SMALL} /></span>{paid ? "You've unlocked this. It opens with the pocket you paid from, on this device." : kind === "video" || kind === "audio" ? "Opens the moment you pay. Plays right here." : "Opens the moment you pay, right here."}</li>
            <li><span className="dot-icon sakura"><Svg svg={HEART} /></span>Every unlock supports {name} directly</li>
            {!paid && <li><span className="dot-icon yuzu"><Svg svg={FILE_SMALL} /></span>{fileName}</li>}
          </ul>
        )}
        {paid && (receipt ?? paidReceipt ?? lnPurchase?.receipt) && <Link href={`/r/${receipt ?? paidReceipt ?? lnPurchase?.receipt}`} className="btn second plain" data-testid="unlock-receipt">See your receipt</Link>}
        {withLightning && !opened && (
          <LightningCheckout name={name} what={`${title} (unlock)`} request={{ kind: "unlock", blockId }} onBack={() => setWithLightning(false)} onPaid={(v) => { void onLightningPaid(v); }} />
        )}
        {pending && <WaitingNotice requestId={pending.id} name={name} amount={cost} onFinal={(o) => { void onPendingFinal(o); }} />}
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {error && (isNoPocket(error) ? <SetUpPocket back={`/${handle}/unlock?b=${blockId}`} label="Set up my pocket" /> : <div className="alert" role="alert">{error}</div>)}
        <div className="status-actions">
          {/* The price is shown to everyone; only who pays for it differs (QA area H). */}
          {!paid && !opened && !isCreator && !withLightning && !lnPurchase && (
            <PayFooter payee={name} amount={BigInt(price)} asset={asset} feeBasisPoints={settings.platformFeeBasisPoints} payingFrom={signedIn && hasPocket} />
          )}
          {isCreator ? <p className="hint">This is your own unlock.</p>
            : opened || withLightning ? null
            : lnPurchase ? <button type="button" className="btn" disabled={Boolean(step)} onClick={() => { void openLightning(lnPurchase); }} data-testid="unlock-open-lightning"><Svg svg={PLAY_SMALL} />Open it</button>
            : !signedIn && lightning ? null
            : !signedIn ? <Link href={`/start?next=${encodeURIComponent(`/${handle}/unlock?b=${blockId}`)}`} className="btn">Get a Tsunagu pocket to unlock</Link>
            : paid ? <button type="button" className="btn" disabled={Boolean(step)} onClick={handleOpen}><Svg svg={PLAY_SMALL} />Open it</button>
            : !hasPocket ? <SetUpPocket asButton back={`/${handle}/unlock?b=${blockId}`} label={`Set up my pocket to unlock for ${cost}`} />
            : <button type="button" className="btn" disabled={Boolean(step)} onClick={handleBuy}><Svg svg={LOCK} />Unlock for {cost}</button>}
          {!lightning && !isCreator && !paid && !opened && lightningFloor && <p className="hint" style={{ margin: 0 }} data-testid="ln-floor" data-min={lightningFloor.min}>{lightningFloor.line}</p>}
          {lightning && !isCreator && !paid && !opened && !withLightning && (
            <>
              {signedIn && <span className="ln-or" aria-hidden="true">or</span>}
              <button type="button" className="btn lightning" data-testid="pay-lightning" disabled={Boolean(step)} onClick={() => setWithLightning(true)}>
                <span className="bolt" aria-hidden="true">⚡</span>Unlock for {cost} with Lightning
              </button>
              <p className="hint" style={{ margin: 0 }}>From any Bitcoin Lightning wallet: no sign-up, no pocket. It opens right here.{!signedIn && <> Or <Link href={`/start?next=${encodeURIComponent(`/${handle}/unlock?b=${blockId}`)}`}>get a pocket</Link>.</>}</p>
            </>
          )}
        </div>
      </main>
    </>
  );
}
