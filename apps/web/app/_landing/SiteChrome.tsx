import Link from "next/link";
import type { ReactNode } from "react";
import { MotionButton } from "./art/MotionFigure";
import "./landing.css";
import "./site.css";

/** Every public page of the site, in the order the header and footer list them. */
export const SITE_PAGES = [
  { href: "/how-it-works", label: "How it works" },
  { href: "/for", label: "Ways to use it" },
  { href: "/lightning", label: "Lightning" },
  { href: "/fees", label: "Fees" },
  { href: "/developers", label: "For developers" },
  { href: "/help", label: "Help" },
] as const;

/**
 * The pages the header names. Lightning stays in the footer, the fees and its own page until it is on
 * the public test network: a top-level tab for something marked "soon" oversold it (visual audit P2 #22).
 */
const HEADER_PAGES = SITE_PAGES.filter((p) => p.href !== "/lightning");

/** The header shared by the landing page and its subpages. `current` marks the page being read. */
export function SiteHeader({ current }: { current?: string }) {
  return (
    <header className="ld-nav">
      <Link href="/" className="ld-brand"><span lang="ja" className="ld-pill">つなぐ</span><span className="display ld-word">Tsunagu</span></Link>
      <nav aria-label="Main" className="ld-links">
        {HEADER_PAGES.map((p) => (
          <Link key={p.href} href={p.href} aria-current={current === p.href ? "page" : undefined}>{p.label}</Link>
        ))}
      </nav>
      <div className="ld-nav-actions">
        {/* On a phone the page links fold into a menu; no script needed. */}
        <details className="site-menu">
          <summary className="ld-signin press">Menu</summary>
          <nav aria-label="Pages" className="site-menu-list">
            {HEADER_PAGES.map((p) => (
              <Link key={p.href} href={p.href} aria-current={current === p.href ? "page" : undefined}>{p.label}</Link>
            ))}
            <Link href="/signin">Sign in</Link>
          </nav>
        </details>
        <Link href="/signin" className="ld-signin press site-signin">Sign in</Link>
        <Link href="/start" className="ld-cta-small press">Claim your link</Link>
      </div>
    </header>
  );
}

/** The footer shared by the landing page and its subpages. */
export function SiteFooter() {
  return (
    <footer className="ld-foot">
      <div className="ld-foot-brand">
        <span className="ld-brand"><span lang="ja" className="ld-pill light">つなぐ</span><span className="display ld-word">Tsunagu</span></span>
        <span>One link. Every way to get paid. Payments run on the Fiber Network, on CKB.</span>
      </div>
      <nav aria-label="Footer" className="ld-foot-links">
        <Link href="/">Home</Link>
        {SITE_PAGES.map((p) => <Link key={p.href} href={p.href}>{p.label}</Link>)}
        <Link href="/start">Claim your link</Link>
      </nav>
      <span className="ld-foot-note">Names and amounts on these pages are examples.</span>
    </footer>
  );
}

/**
 * A subpage of the public site: the shared header, a hero with a vertical Japanese accent and the
 * page's question, the sections, a closing call to claim a link, and the shared footer.
 */
export function SitePage({ current, kicker, title, lede, tate, bg = "var(--washi)", art, children }: {
  current: string; kicker: string; title: string; lede: string; tate: string; bg?: string; art?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="ld">
      <a href="#main" className="ld-skip">Skip to the page</a>
      <SiteHeader current={current} />
      <main id="main">
        <section className="site-hero" style={{ background: bg }} aria-labelledby="site-title">
          <span lang="ja" aria-hidden="true" className="ld-tate site-tate">{tate}</span>
          <div className="ld-wrap site-hero-grid">
            <div className="site-hero-copy">
              <span className="site-kicker">{kicker}</span>
              <h1 id="site-title" className="display">{title}</h1>
              <p className="site-lede">{lede}</p>
            </div>
            {/* The pause button sits under the illustration it controls, on a phone too (visual audit P3 #42). */}
            {art && <div className="site-hero-side"><div className="site-hero-art" data-testid="hero-art">{art}</div><MotionButton className="site-hero-motion" /></div>}
          </div>
        </section>
        {children}
        <section className="ld-section site-final" aria-labelledby="site-final-title">
          <div className="ld-wrap site-final-row">
            <div>
              <h2 id="site-final-title" className="display">Ready to tie your first knot?</h2>
              <p>Claim your link, add a block and share it today. It takes a minute.</p>
            </div>
            <Link href="/start" className="ld-cta-small press site-final-cta">Claim your link</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

/** A titled section of a subpage. */
export function SiteSection({ id, title, intro, tate, children }: { id: string; title: string; intro?: string; tate?: string; children: ReactNode }) {
  return (
    <section id={id} className="ld-section" aria-labelledby={`${id}-title`}>
      {tate && <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-right">{tate}</span>}
      <div className="ld-wrap site-section-wrap">
        <div className="ld-head">
          <h2 id={`${id}-title`} className="display">{title}</h2>
          {intro && <p>{intro}</p>}
        </div>
        <div className="site-body">{children}</div>
      </div>
    </section>
  );
}

/** A grid of plain cards: a coloured tile, a title and a sentence or two. */
export function SiteCards({ items, pairs }: { items: ReadonlyArray<{ title: string; body: ReactNode; bg?: string; mark?: string }>; pairs?: boolean }) {
  return (
    <ul className={pairs ? "site-cards pairs" : "site-cards"}>
      {items.map((c) => (
        <li key={c.title} className="site-card">
          <span className="site-card-mark display" style={{ background: c.bg ?? "var(--sakura-light)" }} aria-hidden="true">{c.mark ?? "◎"}</span>
          <h3 className="display">{c.title}</h3>
          <div className="site-card-body">{c.body}</div>
        </li>
      ))}
    </ul>
  );
}

/** Numbered steps, read top to bottom. */
export function SiteSteps({ steps }: { steps: ReadonlyArray<{ title: string; body: ReactNode }> }) {
  return (
    <ol className="site-steps">
      {steps.map((s, i) => (
        <li key={s.title}>
          <span className="site-step-n display" aria-hidden="true">{i + 1}</span>
          <div><h3 className="display">{s.title}</h3><div>{s.body}</div></div>
        </li>
      ))}
    </ol>
  );
}
