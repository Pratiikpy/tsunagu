"use client";

import { useState } from "react";
import { Svg } from "../_ui/Svg";

/** Shares the current page with the system sheet, or copies its link where sharing is unavailable. */
export function ShareButton({ name, icon, label = "Share this page", wide = false }: { name: string; icon: string; label?: string; wide?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function handleShare() {
    const url = window.location.href;
    if (navigator.share) {
      await navigator.share({ title: `${name} on Tsunagu`, url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard.writeText(url).then(() => setCopied(true), () => undefined);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <button type="button" aria-label={wide ? undefined : copied ? "Link copied" : label}
      className={wide ? "btn" : "round-btn press top-right"} onClick={handleShare}>
      <Svg svg={icon} />
      {wide && (copied ? "Link copied" : label)}
      <span className="sr-only" role="status" aria-live="polite">{copied ? "Link copied" : ""}</span>
    </button>
  );
}
