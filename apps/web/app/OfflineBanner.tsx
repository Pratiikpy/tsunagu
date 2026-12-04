"use client";

import { useSyncExternalStore } from "react";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); };
}

/** Shown on every page while the device is offline (design board F_Offline, condensed). */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="offline-banner" data-testid="offline">
      <strong lang="ja">圏外</strong> You&apos;re offline. Paying and sending wait for a connection, and nothing is sent until then.
    </div>
  );
}
