"use client";

import { formatAmount, type AssetId, type UnlockKind } from "@tsunagu/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getPocket, spendable, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { buyUnlock, openUnlock } from "@/lib/unlock-client";
import { LocalPrice } from "../../_ui/LocalPrice";

type Props = {
  handle: string; name: string; blockId: string; title: string; description: string; cover: string | null; price: string; kind: UnlockKind; fileName: string; bytes: number;
  signedIn: boolean; isCreator: boolean; paid: boolean; settings: PocketSettings; rpId: string;
  /** What the price is in. */
  asset: AssetId;
};

const KIND_LABEL: Record<UnlockKind, string> = { video: "Video", audio: "Audio", image: "Photo", file: "File" };
const sizeLabel = (n: number) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Pay, then the file opens in this browser: the key comes from the payment's own secret. */
export function UnlockView({ asset, handle, name, blockId, title, description, cover, price, kind, fileName, bytes, signedIn, isCreator, paid: wasPaid, settings, rpId }: Props) {
  const [paid, setPaid] = useState(wasPaid);
  const [opened, setOpened] = useState<{ url: string; mime: string; fileName: string } | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cost = formatAmount(BigInt(price), asset);
  useEffect(() => () => { if (opened) URL.revokeObjectURL(opened.url); }, [opened]);

  const pocketLoader = () => unlockKitKey(rpId).then((k) => getPocket(settings, k, false));

  async function handleBuy() {
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await pocketLoader();
      if (!pocket?.channelId || (await pocket.isClosed())) throw new Error("Open your pocket and add money first.");
      const have = await spendable(pocket, asset);
      if (have < BigInt(price)) throw new Error(`Your pocket has ${formatAmount(have, asset)} ready; this needs ${formatAmount(BigInt(price), asset)}. ${asset === "ckb" ? "Add money" : "Add RUSD"} first.`);
      setStep(`Paying ${cost}…`);
      const r = await buyUnlock(pocket, blockId);
      if (r.status !== "Success") {
        setStep(null);
        setError(r.status === "Failed" ? "The payment didn't go through. Nothing was taken." : `Your payment is on its way to ${name}. This opens as soon as it lands; come back in a little while.`);
        return;
      }
      setPaid(true);
      setStep("Opening…");
      setOpened(await openUnlock(blockId, async () => pocket, r.id));
      setStep(null);
    } catch (e) {
      setStep(null);
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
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
      setError(e instanceof Error ? e.message : "That didn't open. Try again.");
    }
  }

  return (
    <main className="pocket-body" style={{ gap: 14 }}>
      <Link href={`/${handle}`} className="see-all">← {name}&apos;s page</Link>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
        <span className={`pill ${paid ? "ok" : ""}`}>{paid ? "Unlocked 開封" : "Unlock 限定"}</span>
        <h1 className="display" style={{ margin: 0, fontSize: 22 }}>{title}</h1>
        <span className="sub">{KIND_LABEL[kind]} · {sizeLabel(bytes)} · from tsunagu/{handle}</span>
        <span><strong>{cost}</strong><LocalPrice shannons={price} asset={asset} /></span>
      </div>
      {opened ? (
        <div className="card unlock-media" data-testid="unlock-opened" style={{ gap: 10 }}>
          {opened.mime.startsWith("video/") && <video src={opened.url} controls playsInline style={{ width: "100%", borderRadius: 14 }} />}
          {opened.mime.startsWith("audio/") && <audio src={opened.url} controls style={{ width: "100%" }} />}
          {opened.mime.startsWith("image/") && <img src={opened.url} alt={title} style={{ width: "100%", borderRadius: 14 }} />}
          <a href={opened.url} download={opened.fileName} className="btn second plain" data-testid="unlock-download">Save {opened.fileName}</a>
          <span className="sub">Yours to open again any time on this device.</span>
        </div>
      ) : (
        <div className="card" style={{ gap: 8 }}>
          {cover && (
            <div className="unlock-cover" data-testid="unlock-cover-view">
              <img src={`/api/images/${cover}`} alt="" width={390} height={260} />
              <span className="pill">{paid ? "Unlocked 開封" : "Locked 限定"}</span>
            </div>
          )}
          {description && <p style={{ margin: 0 }}>{description}</p>}
          <span className="sub">{paid ? "You've unlocked this." : `Opens the moment you pay. Plays right here. Every unlock supports ${name} directly.`}</span>
          {!paid && <span className="sub">{fileName}</span>}
        </div>
      )}
      {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {error && <div className="alert" role="alert">{error}</div>}
      {isCreator ? <p className="hint">This is your own unlock.</p>
        : !signedIn ? <Link href="/start" className="btn">Get a Tsunagu pocket to unlock</Link>
        : opened ? null
        : paid ? <button type="button" className="btn" disabled={Boolean(step)} onClick={handleOpen}>Open it</button>
        : <button type="button" className="btn" disabled={Boolean(step)} onClick={handleBuy}>Unlock for {cost}</button>}
    </main>
  );
}
