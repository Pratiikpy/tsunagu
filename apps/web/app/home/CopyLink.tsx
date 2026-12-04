"use client";

import { useState } from "react";
import { Svg } from "../_ui/Svg";

/** Copy (or share) the creator's public link. */
export function CopyLink({ handle, icon }: { handle: string; icon: string }) {
  const [done, setDone] = useState(false);
  async function handleShare() {
    const url = `${window.location.origin}/${handle}`;
    if (navigator.share) { await navigator.share({ title: `tsunagu/${handle}`, url }).catch(() => undefined); return; }
    await navigator.clipboard.writeText(url).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); }, () => undefined);
  }
  return (
    <button type="button" className="step press" onClick={handleShare}>
      <span className="num"><Svg svg={icon} /></span>
      <span className="grow"><strong>{done ? "Link copied" : "Share your link"}</strong><span className="sub">tsunagu/{handle}</span></span>
    </button>
  );
}
