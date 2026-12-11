"use client";

import { useState } from "react";
import { Svg } from "../_ui/Svg";
import { ShareTools } from "../_ui/ShareTools";

/**
 * Share the creator's page: the link (always visible, so a blocked clipboard never leaves her with
 * nothing), copy, the phone's share sheet where there is one, and a QR code for a stall or a poster
 * (creator audit P2-12: the row only copied, and silently did nothing when copying was refused).
 */
export function CopyLink({ handle, icon }: { handle: string; icon: string }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [canShare, setCanShare] = useState(false);
  async function handleOpen() {
    const link = `${window.location.origin}/${handle}`;
    setUrl(link);
    setCanShare(typeof navigator.share === "function");
    setOpen((v) => !v);
  }
  async function handleNativeShare() {
    if (url && navigator.share) await navigator.share({ title: `tsunagu/${handle}`, url }).catch(() => undefined);
  }
  return (
    <>
      <button type="button" className="step press" onClick={() => void handleOpen()} aria-expanded={open} data-testid="share-page">
        <span className="num"><Svg svg={icon} /></span>
        <span className="grow"><strong>Share your link</strong><span className="sub">tsunagu/{handle} · link, QR code</span></span>
      </button>
      {open && url && (
        <div className="share-page-panel" data-testid="share-page-panel">
          <ShareTools url={url} title={`tsunagu/${handle}`} heading="Your page" hint="Put the link in your bio, or print the code for a stall or a poster: scanning opens your page." />
          {canShare && <button type="button" className="btn second" onClick={() => void handleNativeShare()}>Share with an app…</button>}
        </div>
      )}
    </>
  );
}
