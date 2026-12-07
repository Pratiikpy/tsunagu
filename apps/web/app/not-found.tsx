import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ICONS as NF } from "./_boards/F_NotFound";
import { fillPattern, Svg } from "./_ui/Svg";
import { NotFoundBody } from "./NotFoundBody";

export const metadata: Metadata = { title: "Page not found" };

/** Not found (design board F_NotFound): any unknown link, receipt or page. */
export default async function NotFound() {
  // Rendered per request, so its scripts carry this request's CSP nonce (proxy.ts).
  await connection();
  return (
    <div className="phone pocket-page" style={{ background: "var(--fuji-light)" }}>
      <header className="pocket-scene nf">
        <Svg svg={fillPattern(NF[0])} />
        {/* Lazy: Next keeps this page in every page's payload, and an eager image there is preloaded (unused) on every page. */}
        <img src="/art/boardfnotfound-1.svg" alt="" loading="lazy" />
        <Link href="/" aria-label="Back to Tsunagu home" className="round-btn press top-left"><Svg svg={NF[1]} /></Link>
        <span lang="ja" aria-hidden="true" className="tate-tag display">迷子</span>
      </header>
      <main className="pocket-body">
        <NotFoundBody searchIcon={NF[2] as string} />
      </main>
    </div>
  );
}
