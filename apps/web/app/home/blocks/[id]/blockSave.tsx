"use client";

import { useRef, useState, type CSSProperties } from "react";
import { send, type Sent } from "@/lib/send";

/**
 * Saving a block from its editor. Every save carries the version the editor opened (or last saved),
 * so a newer change made in another tab or on another device is refused rather than undone; the
 * refusal and any other failure come back as a sentence, and the editor keeps what was typed.
 */
export function useBlockSave(id: string, openedVersion: string) {
  const version = useRef(openedVersion);
  return {
    async save(body: Record<string, unknown>, fallback = "That didn't save. Try again."): Promise<Sent<{ version?: string }>> {
      const r = await send<{ version?: string }>(`/api/blocks/${id}`, { method: "PATCH", json: { ...body, version: version.current }, fallback });
      if (r.ok && r.data.version) version.current = r.data.version;
      return r;
    },
    /** An upload changed the block too: carry on from the version it left. */
    carryOn(next: string | null) { if (next) version.current = next; },
  };
}

type RemoveProps = {
  id: string;
  title: string;
  disabled?: boolean;
  /** Where the Remove button sits in the editor's two-column button row. */
  style?: CSSProperties;
  onRemoved(): void;
  onError(message: string): void;
};

/**
 * Remove a block, asked first: one tap used to take a live block off the page at once (QA area B).
 * Past payments and receipts stay whatever happens, and the question says so.
 */
export function RemoveBlock({ id, title, disabled, style, onRemoved, onError }: RemoveProps) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleRemove() {
    setBusy(true);
    const r = await send(`/api/blocks/${id}`, { method: "DELETE", fallback: "That block wasn't removed. Try again." });
    if (!r.ok) { setBusy(false); setAsking(false); onError(r.error); return; }
    onRemoved();
  }

  if (!asking) {
    return <button type="button" className="btn second plain danger" disabled={disabled} onClick={() => setAsking(true)} style={style}>Remove</button>;
  }
  return (
    <div className="card confirm-remove" role="group" aria-labelledby={`remove-${id}`} data-testid="confirm-remove" style={{ gridColumn: "1 / -1", gap: 10 }}>
      <strong id={`remove-${id}`}>Remove “{title.trim() || "this block"}” from your page?</strong>
      <span className="sub">Fans won&apos;t be able to pay for it any more. Payments and receipts so far stay.</span>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <button type="button" className="btn second plain" disabled={busy} onClick={() => setAsking(false)} autoFocus>Keep it</button>
        <button type="button" className="btn second plain danger" disabled={busy} onClick={handleRemove}>{busy ? "Removing…" : "Yes, remove it"}</button>
      </div>
    </div>
  );
}
