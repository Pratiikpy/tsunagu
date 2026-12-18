"use client";

import { useState } from "react";

/** Copies `text` and says so for two seconds; the label names what is copied for screen readers. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch { /* the text stays on the page to select by hand */ }
  };
  return (
    <button type="button" className="brand-copy press" onClick={copy} aria-label={`Copy ${label}`}>
      <span aria-live="polite">{done ? "Copied" : "Copy"}</span>
    </button>
  );
}
