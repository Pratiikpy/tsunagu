"use client";

import qrcode from "qrcode-generator";
import { useCallback, useMemo, useState } from "react";

/** The QR code for a link, as SVG markup generated here from the link itself (never from user markup). */
export function qrSvg(url: string): string {
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

/**
 * How tall each embed card is, at 300 to 360 px wide, with the longest title it can have (two lines;
 * a longer one ends in an ellipsis). The frame is sized to the card so nothing is clipped: a goal or
 * group order card has a line more than a shop card (QA area B: 200 px cut its button).
 */
export const EMBED_HEIGHT = { shop: 230, order: 290 } as const;

/** The embed code for a creator's own website: a card that opens the real page to pay. */
export function embedCode(embedUrl: string, title: string, kind: keyof typeof EMBED_HEIGHT = "shop"): string {
  return `<iframe src="${embedUrl}" title="${title.replace(/"/g, "&quot;")}" width="360" height="${EMBED_HEIGHT[kind]}" style="border:0;border-radius:16px;max-width:100%" loading="lazy"></iframe>`;
}

/** Copy text to the clipboard and remember which thing was copied, for the button's "Copied". */
export function useCopy(): { copied: string | null; copy: (label: string, text: string) => Promise<void> } {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = useCallback(async (label: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(label); } catch { setCopied(null); }
  }, []);
  return { copied, copy };
}

/**
 * Ways to sell a block outside the page: its pay link, a QR code to print or show at a stall, and
 * an embed card for the creator's own website.
 */
export function ShareTools({ url, embedUrl, title, heading = "Sell it anywhere", hint = "Print it or show it at your stall: scanning opens this item, ready to pay." }: { url: string; embedUrl?: string; title: string; heading?: string; hint?: string }) {
  const { copied, copy } = useCopy();
  const svg = useMemo(() => qrSvg(url), [url]);
  const embed = embedUrl && embedCode(embedUrl, title);
  return (
    <section className="card share-tools" aria-labelledby="share-title" style={{ gap: 10 }} data-testid="share-tools">
      <strong id="share-title">{heading}</strong>
      <div className="share-link">
        <span className="sub" data-testid="pay-link">{url}</span>
        <button type="button" className="btn second plain small" onClick={() => copy("link", url)}>{copied === "link" ? "Copied" : "Copy link"}</button>
      </div>
      {/* The SVG is generated here from the item's own URL, never from user-supplied markup. */}
      <div className="qr" data-testid="qr" role="img" aria-label={`QR code for ${title}`} dangerouslySetInnerHTML={{ __html: svg }} />
      <span className="sub">{hint}</span>
      {embed && <details className="embed-more">
        <summary>Embed on your website</summary>
        <textarea readOnly rows={3} value={embed} aria-label="Embed code" style={{ width: "100%", fontSize: 12 }} />
        <button type="button" className="btn second plain small" onClick={() => copy("embed", embed)}>{copied === "embed" ? "Copied" : "Copy embed code"}</button>
      </details>}
    </section>
  );
}
