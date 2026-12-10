"use client";

import { formatAmount, type AssetId, type CampaignState } from "@tsunagu/core";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ICONS as SHARE } from "../../../../_boards/V3Share";
import { AmountBar } from "../../../../_ui/AmountBar";
import { Scene } from "../../../../_ui/Scene";
import { embedCode, qrSvg, useCopy } from "../../../../_ui/ShareTools";
import { Svg } from "../../../../_ui/Svg";
import { Thread } from "../../../../_ui/Thread";
import { friendlyError, PersonError } from "@/lib/person-error";

const LINK = SHARE[2];
const COPY = SHARE[3];
const SEND = SHARE[4];
const QR = SHARE[5];
const CODE = SHARE[6];
const LOCK = SHARE[7];
const ARROW = SHARE[9];
/** The saved QR image: large enough to print sharp on a poster at a stall. */
const QR_PNG = 1024;

type Props = {
  id: string; kind: "group_order" | "goal"; title: string; status: CampaignState; joined: number; target: number;
  targetAmount: string | null; heldAmount: string; assetId: AssetId; url: string; embedUrl: string;
  /** "5 days left", worked out on the server so the page and its hydration agree. */
  left: string;
};

const SEAL: Partial<Record<CampaignState, string>> = { open: "Live", filled: "Full", settling: "Paid", partial: "Paid", complete: "Paid", closing: "Closed", refunded: "Closed" };

/** Draw the QR's SVG onto a white square and save it as a PNG, which every phone keeps in its photos. */
async function saveQrPng(svg: string, fileName: string): Promise<void> {
  const image = new Image();
  const src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("The QR code couldn't be drawn")); image.src = src; });
    const canvas = document.createElement("canvas");
    canvas.width = QR_PNG; canvas.height = QR_PNG;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new PersonError("This browser can't save images");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, QR_PNG, QR_PNG);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, QR_PNG, QR_PNG);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new PersonError("The QR code couldn't be saved");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** The share screen after publishing (V3Share), reusing the share tools' QR, copy and embed code. */
export function ShareOrder({ id, kind, title, status, joined, target, targetAmount, heldAmount, assetId, url, embedUrl, left }: Props) {
  const { copied, copy } = useCopy();
  const [showEmbed, setShowEmbed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const svg = useMemo(() => qrSvg(url), [url]);
  const embed = embedCode(embedUrl, title, "order");
  const shown = url.replace(/^https?:\/\//, "");
  const isGoal = kind === "goal" && targetAmount !== null;
  const live = status === "open" || status === "filled";
  const thing = isGoal ? "goal" : "group order";

  async function handleShare() {
    setNote(null);
    if (navigator.share) {
      await navigator.share({ title, text: isGoal ? `Help with ${title} on Tsunagu` : `Join ${title} on Tsunagu`, url }).catch(() => undefined);
      return;
    }
    await copy("link", url);
    setNote("Sharing isn't available in this browser, so the link was copied instead.");
  }

  async function handleSaveQr() {
    setNote(null);
    try {
      await saveQrPng(svg, `tsunagu-${isGoal ? "goal" : "order"}-qr.png`);
      setNote("QR code saved. Print it or show it at your stall.");
    } catch (e) {
      setNote(friendlyError(e, "The QR code couldn't be saved"));
    }
  }

  return (
    <div className="phone">
      <Scene height={318} bg="var(--matcha-light)" pattern="/art/v3share-bg.svg" patternOpacity={1} art="/art/v3share-1.svg"
        back={{ href: `/home/orders/${id}`, label: isGoal ? "Back to your goal" : "Back to your order" }}>
        <span lang="ja" aria-hidden="true" className="share-tate display">できた</span>
        <div className="share-qr-card">
          {/* Generated here from the order's own link, never from user-supplied markup. */}
          <div className="share-qr" role="img" aria-label={`QR code for ${title}`} data-testid="qr" dangerouslySetInnerHTML={{ __html: svg }} />
        </div>
      </Scene>
      <main className="share-body" data-testid="share-order">
        <div className="share-head">
          <h1 className="display">{live ? <>Your {thing}<br />is live!</> : <>Your {thing}<br />has closed</>}</h1>
          <span className="share-seal display" aria-label={`Status: ${SEAL[status] ?? "Live"}`}>{SEAL[status] ?? "Live"}</span>
        </div>
        <div className="share-link-row">
          <Svg svg={LINK} />
          <span className="grow" data-testid="pay-link" title={url}>{shown}</span>
          <button type="button" className="share-copy press" onClick={() => { setNote(null); void copy("link", url); }}><Svg svg={COPY} />{copied === "link" ? "Copied" : "Copy"}</button>
        </div>
        <div className="share-actions">
          <button type="button" className="share-action press" onClick={handleShare}><span className="tile" style={{ background: "var(--matcha-light)" }}><Svg svg={SEND} /></span>Share</button>
          <button type="button" className="share-action press" onClick={handleSaveQr}><span className="tile" style={{ background: "var(--yuzu-light)" }}><Svg svg={QR} /></span>Save QR</button>
          <button type="button" className="share-action press" aria-expanded={showEmbed} aria-controls="share-embed" onClick={() => setShowEmbed((v) => !v)}><span className="tile" style={{ background: "var(--fuji-light)" }}><Svg svg={CODE} /></span>Embed</button>
        </div>
        <p className="sr-only" role="status" aria-live="polite">{copied === "link" ? "Link copied" : copied === "embed" ? "Embed code copied" : ""}</p>
        {note && <p className="hint" role="status">{note}</p>}
        {showEmbed && (
          <div id="share-embed" className="card share-embed">
            <label htmlFor="embed-code" className="sub">Put this on your own website. It shows the {thing} and opens Tsunagu to join.</label>
            <textarea id="embed-code" readOnly rows={3} value={embed} />
            <button type="button" className="btn second plain small" onClick={() => copy("embed", embed)}>{copied === "embed" ? "Copied" : "Copy embed code"}</button>
          </div>
        )}
        <div className="share-tip">
          <Svg svg={LOCK} />
          <p><strong>Tip:</strong> tell {isGoal ? "supporters" : "joiners"} their money is held, not sent. {isGoal
            ? `If the goal of ${formatAmount(BigInt(targetAmount as string), assetId)} isn't reached, it comes back to them by itself.`
            : `If ${target} people don't join, it comes back to them by itself.`}</p>
        </div>
        <div className="share-progress">
          {isGoal ? <AmountBar held={BigInt(heldAmount)} target={BigInt(targetAmount as string)} /> : <Thread joined={joined} target={target} />}
          <span><strong>{isGoal ? `${formatAmount(BigInt(heldAmount), assetId)} of ${formatAmount(BigInt(targetAmount as string), assetId)}` : `${joined} of ${target}`}</strong><br /><span className="sub">{left}</span></span>
        </div>
        <Link href={`/home/orders/${id}`} className="btn share-cta">{isGoal ? "Go to my goal" : "Go to my order"}<Svg svg={ARROW} /></Link>
      </main>
    </div>
  );
}
