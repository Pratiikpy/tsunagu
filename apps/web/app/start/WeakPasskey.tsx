"use client";

import { NO_BACKUP_LOCK } from "@/lib/passkey-backup";
import { Art } from "../Art";

type Props = { busy: boolean; onRetry: () => void };

/** The passkey just made can't lock a pocket's backup: what that means and how to make one that can. */
export function WeakPasskey({ busy, onRetry }: Props) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }} data-testid="weak-passkey">
      <div className="alert" role="alert">{NO_BACKUP_LOCK}</div>
      <button type="button" className="btn" onClick={onRetry} disabled={busy}>
        <Art name="keyButton" />{busy ? "Making your passkey…" : "Try another passkey"}
      </button>
      <p className="hint">Nothing was saved yet, so you can simply try again.</p>
    </div>
  );
}
