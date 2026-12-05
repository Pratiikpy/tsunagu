"use client";

import qrcode from "qrcode-generator";
import { useMemo, useState } from "react";

/**
 * Ways to sell a block outside the page: its pay link, a QR code to print or show at a stall, and
 * an embed card for the creator's own website.
 */
export function ShareTools({ url, embedUrl, title, heading = "Sell it anywhere", hint = "Print it or show it at your stall: scanning opens this item, ready to pay." }: { url: string; embedUrl?: string; title: string; heading?: string; hint?: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const svg = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [url]);
  const embed = embedUrl && `<iframe src="${embedUrl}" title="${title.replace(/"/g, "&quot;")}" width="360" height="200" style="border:0;border-radius:16px" loading="lazy"></iframe>`;
  async function copy(label: string, text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(label); } catch { setCopied(null); }
  }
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
      {embed && <details>
        <summary>Embed on your website</summary>
        <textarea readOnly rows={3} value={embed} aria-label="Embed code" style={{ width: "100%", fontSize: 12 }} />
        <button type="button" className="btn second plain small" onClick={() => copy("embed", embed)}>{copied === "embed" ? "Copied" : "Copy embed code"}</button>
      </details>}
    </section>
  );
}
