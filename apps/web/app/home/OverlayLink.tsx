"use client";

import { useState } from "react";

/** The creator's stream overlay link, to paste into OBS or Streamlabs as a browser source. */
export function OverlayLink({ handle }: { handle: string }) {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    const url = `${window.location.origin}/overlay/${handle}`;
    await navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => undefined);
  }
  return (
    <div className="card" style={{ gap: 6 }} data-testid="overlay-link">
      <strong>Stream overlay</strong>
      <span className="sub">Treats with a note pop up on your stream. In OBS or Streamlabs, add a Browser source with this link (transparent background). <a href={`/overlay/${handle}?test=1`} target="_blank" rel="noopener noreferrer">See a sample</a></span>
      <div className="share-link">
        <span className="sub">tsunagu/overlay/{handle}</span>
        <button type="button" className="btn second plain small" onClick={handleCopy}>{copied ? "Copied" : "Copy overlay link"}</button>
      </div>
    </div>
  );
}
