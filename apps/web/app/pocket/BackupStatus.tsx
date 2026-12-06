"use client";

import { useEffect, useState } from "react";

/**
 * "Backed up to your passkey" (ADR-14): the pocket saves an encrypted backup before every signature,
 * so a lost phone isn't lost money. Shows when it was last saved; refreshes as payments happen.
 */
export function BackupStatus({ refreshKey }: { refreshKey: string }) {
  const [savedAt, setSavedAt] = useState<Date | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void fetch("/api/pocket/kit?meta=1", { headers: { "x-pocket-role": "main" }, cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ backup: { savedAt: string } | null }>) : { backup: null }))
      .then((j) => { if (live) setSavedAt(j.backup ? new Date(j.backup.savedAt) : null); })
      .catch(() => { if (live) setSavedAt(null); });
    return () => { live = false; };
  }, [refreshKey]);
  if (savedAt === undefined) return null;
  return (
    <p className="sub" data-testid="backup-status" style={{ margin: 0 }}>
      {savedAt
        ? <>Backed up to your passkey · <time dateTime={savedAt.toISOString()}>{savedAt.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>. Lose this phone and your money can still come back to your wallet.</>
        : "Your backup will be saved with your first payment."}
    </p>
  );
}
