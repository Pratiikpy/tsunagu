"use client";

import { useEffect, type RefObject } from "react";
import { serveLock, type PocketRole } from "./pocket-client";

/**
 * A serving pocket says so the moment it stops being able to sign: its page is hidden (the phone
 * locks, the person switches app or tab), closed, or left for another screen. The server then
 * stops counting it as connected, so a sale goes to the helper or waits at the hub, rather than
 * being sent to a pocket that has just gone (QA area A, finding 4). Without this the server only
 * notices 25 s later (CONNECTED_MS), and a sale in that window sat on "Confirming…" for minutes.
 *
 * Coming back needs nothing: the pocket's next call to the hub records it as present again (a
 * desktop tab that keeps serving in the background is therefore present again within seconds,
 * which is true: it still signs). A pocket that dies without any of these events (a crash, a
 * dropped network) is still only noticed after CONNECTED_MS.
 */
export function reportAway(role: PocketRole): void {
  const url = `/api/pocket/presence?role=${role}`;
  try {
    if (navigator.sendBeacon?.(url)) return;
  } catch { /* fall through to fetch */ }
  void fetch(url, { method: "POST", keepalive: true }).catch(() => undefined);
}

/**
 * While the pocket serves (`loop` holds its serve() promise), report it away whenever its page
 * hides or closes, and when the screen is left: then only after the loop has finished its last
 * round, so a call still under way can't mark it present again after the report.
 */
export function useReportAwayWhenGone(role: PocketRole, serving: boolean, loop: RefObject<Promise<void> | null>): void {
  useEffect(() => {
    if (!serving) return;
    const releaseLock = serveLock(role);
    const onHide = () => reportAway(role);
    const onVisibility = () => { if (document.visibilityState === "hidden") reportAway(role); };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      const running = loop.current;
      if (running) void running.finally(() => { reportAway(role); releaseLock(); });
      else { reportAway(role); releaseLock(); }
    };
  }, [role, serving, loop]);
}
