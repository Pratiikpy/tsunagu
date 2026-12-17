"use client";

import { NO_BACKUP_LOCK } from "@/lib/passkey-backup";
import { Art } from "../Art";

type Props = { busy: boolean; onRetry: () => void; onKeep: () => void };

/** The passkey just made can't lock a pocket's backup: keep the key in this browser, or make one that can. */
export function WeakPasskey({ busy, onRetry, onKeep }: Props) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }} data-testid="weak-passkey">
      <div className="alert" role="alert">{NO_BACKUP_LOCK}</div>
      <button type="button" className="btn" onClick={onKeep} disabled={busy}>
        <Art name="keyButton" />{busy ? "One moment…" : "Keep the backup in this browser"}
      </button>
      <p className="hint">Good for trying Tsunagu on this computer. The backup then opens only in this browser, so keep small amounts in it.</p>
      <button type="button" className="btn second" onClick={onRetry} disabled={busy}>Try another passkey</button>
    </div>
  );
}
