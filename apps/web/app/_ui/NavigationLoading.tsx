"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** A navigation shorter than this never shows the loading screen, so fast pages never flash. */
const SHOW_AFTER_MS = 450;
/** Once shown, the screen stays at least this long, so it fades rather than blinks. */
const MIN_SHOWN_MS = 300;
/** A click that never became a navigation (prevented by its own page) stops waiting after this. */
const GIVE_UP_MS = 20_000;

/** First path segments that are Tsunagu's own pages; any other first segment is a creator's handle. */
const APP_ROUTES: Record<string, string> = {
  home: "Opening your home", money: "Opening your money", pocket: "Opening your pocket", r: "Opening the receipt",
  asks: "Opening your request", bill: "Opening the bill", clubs: "Opening your clubs", settle: "Opening your tab",
  "shop-orders": "Opening your order", start: "Opening Tsunagu", signin: "Opening Tsunagu", look: "Opening your looks",
  helper: "Opening your helper", embed: "Opening Tsunagu", overlay: "Opening Tsunagu", dev: "Opening Tsunagu",
};

/** Screens a level deeper that people open often, named for what they show. */
const DEEPER: Record<string, string> = {
  "home/supporters": "Opening your supporters", "home/orders": "Opening your order", "home/stats": "Opening your stats",
  "home/settings": "Opening your settings", "home/invoices": "Opening your invoices", "money/waiting": "Opening what's waiting for you",
  "pocket/held": "Opening what's held", "pocket/out": "Opening take out", "pocket/add": "Opening add money",
};
const ART = ["/art/f_loading-1.svg", "/art/f_loading-2.svg"];

function titleFor(path: string): string {
  const [, first = "", second = ""] = path.split("/");
  if (!first) return "Opening Tsunagu";
  const deeper = DEEPER[`${first}/${second}`];
  if (deeper) return deeper;
  return APP_ROUTES[first] ?? (/^[a-z0-9_]{3,30}$/.test(first) ? `Opening tsunagu/${first}` : "Opening Tsunagu");
}

/** The link a click is about to follow inside the app, or null when the browser handles it itself. */
function inAppDestination(e: MouseEvent): string | null {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = (e.target as Element | null)?.closest?.("a");
  if (!a || !a.href || a.hasAttribute("download") || (a.target && a.target !== "_self")) return null;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return null;
  // Same page (a hash, or only its query changing): nothing slow to wait for.
  return url.pathname === window.location.pathname ? null : url.pathname;
}

/**
 * The loading screen for slow navigations (design board F_Loading). Pages render on the server and
 * arrive whole, so a quick tap shows nothing at all; only a navigation still waiting after
 * SHOW_AFTER_MS shows this screen, until the new page is there. It is a layer, not a Suspense
 * fallback: a fallback would stream every page, which turns real 404s and redirects into 200s.
 */
export function NavigationLoading() {
  const pathname = usePathname();
  const [pending, setPending] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const shownAt = useRef(0);

  useEffect(() => {
    // The scene is fetched now, while the network is idle, so a slow navigation can show it at once.
    for (const src of ART) new Image().src = src;
    // Capture phase: Next's <Link> cancels the browser's own navigation in its click handler.
    const onClick = (e: MouseEvent) => { const to = inAppDestination(e); if (to) setPending(to); };
    const onPop = () => setPending(null);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop);
    return () => { document.removeEventListener("click", onClick, true); window.removeEventListener("popstate", onPop); };
  }, []);

  // The new page is there: done waiting.
  useEffect(() => { setPending(null); }, [pathname]);

  useEffect(() => {
    if (!pending) {
      if (!shown) return;
      const t = setTimeout(() => setShown(false), Math.max(0, MIN_SHOWN_MS - (Date.now() - shownAt.current)));
      return () => clearTimeout(t);
    }
    const show = setTimeout(() => { shownAt.current = Date.now(); setShown(true); }, SHOW_AFTER_MS);
    const giveUp = setTimeout(() => setPending(null), GIVE_UP_MS);
    return () => { clearTimeout(show); clearTimeout(giveUp); };
  }, [pending, shown]);

  const title = pending ? titleFor(pending) : "";
  return (
    <>
      <p className="sr-only" role="status" aria-live="polite">{shown && pending ? `${title}…` : ""}</p>
      {shown && <LoadingScreen title={title} />}
    </>
  );
}

/** The screen itself: the scene, the spinner, the page's outline while it arrives. */
function LoadingScreen({ title }: { title: string }) {
  const lines = [0, 1, 2];
  return (
    <div className="loading-screen" aria-hidden="true" data-testid="loading-screen">
      <div className="phone">
        <header className="loading-scene">
          <img className="loading-pattern" src="/art/f_loading-1.svg" alt="" />
          <img className="loading-art" src="/art/f_loading-2.svg" alt="" width={390} height={134} />
          <span lang="ja" className="home-pill top-left">つなぐ</span>
        </header>
        <div className="loading-head">
          <div className="loading-ring">
            <svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="14" fill="none" stroke="#E2D8CE" strokeWidth="5" /><path d="M20 6a14 14 0 0114 14" fill="none" stroke="#D9434E" strokeWidth="5" strokeLinecap="round" /></svg>
          </div>
          <h1 className="display">{title}</h1>
          <span>Tying the threads together…</span>
        </div>
        <div className="loading-body">
          <div className="loading-card">
            <div className="kv"><i style={{ width: 110, height: 22 }} /><i style={{ width: 70, height: 16 }} /></div>
            <div className="loading-row"><i className="sq" style={{ width: 46, height: 46 }} /><div><i style={{ width: "80%", height: 16 }} /><i style={{ width: "50%", height: 12 }} /></div></div>
            <div className="loading-beads">{Array.from({ length: 20 }, (_, i) => <i key={i} />)}</div>
            <i style={{ height: 56, borderRadius: 22 }} />
          </div>
          {lines.map((n) => <div key={n} className="loading-line"><i className="sq" /><i style={{ width: "55%", height: 14 }} /><i style={{ width: 40, height: 14, marginLeft: "auto" }} /></div>)}
          <div className="loading-note"><i style={{ width: "40%", height: 14 }} /><i style={{ width: "85%", height: 12 }} /></div>
          <p>Taking long? Your money is never touched while a page loads.</p>
        </div>
      </div>
    </div>
  );
}
