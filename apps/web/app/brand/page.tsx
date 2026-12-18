import type { Metadata } from "next";
import { SitePage, SiteSection } from "../_landing/SiteChrome";
import { Cast } from "./Cast";
import { CopyButton } from "./CopyButton";
import "./brand.css";

export const metadata: Metadata = {
  title: "Brand kit: Tsunagu's logo, colours, type and words",
  description: "Everything needed to write or post about Tsunagu: the logo and icon, the colours, the fonts, the characters, ready-to-paste descriptions and product images.",
  openGraph: { siteName: "Tsunagu", type: "website", title: "Tsunagu brand kit", description: "Logo, colours, type, characters and words. One click to download.", images: [{ url: "/brand/og.jpg", width: 1200, height: 630, alt: "The Tsunagu brand kit: characters and colours" }] },
  twitter: { card: "summary_large_image", site: "@usetsunagu", title: "Tsunagu brand kit", description: "Logo, colours, type, characters and words. One click to download.", images: ["/brand/og.jpg"] },
};

const COLOURS = [
  { name: "Ink", hex: "#2E2430", use: "Text and outlines", dark: true },
  { name: "Washi", hex: "#FBF6EE", use: "Paper background" },
  { name: "Sakura", hex: "#F4B6C2", use: "Main colour, buttons" },
  { name: "Akane", hex: "#D9434E", use: "The red thread, accents", dark: true },
  { name: "Matcha", hex: "#BCDDB7", use: "Money that arrived" },
  { name: "Yuzu", hex: "#F6D98A", use: "Coins and highlights" },
  { name: "Fuji", hex: "#CBC3EC", use: "Calm panels" },
  { name: "Plum", hex: "#6E5A68", use: "Secondary text", dark: true },
] as const;

const TYPE = [
  { name: "Mochiy Pop One", role: "Headings and the wordmark", cls: "display", sample: "One link. Every way to get paid." },
  { name: "Zen Maru Gothic", role: "Everything people read", cls: "brand-body", sample: "Your money stays in your own pocket until the order fills." },
  { name: "Klee One", role: "Handwritten notes, sparingly", cls: "brand-hand", sample: "Thank you for the treat!" },
] as const;

const WORDS = [
  { id: "tagline", label: "Tagline", text: "One link. Every way to get paid." },
  { id: "line", label: "One line", text: "Tsunagu is one link where creators and organizers get paid every way they need: tips, a shop, memberships, invoices, paid questions and group orders where nobody is charged until the order fills." },
  { id: "short", label: "Short description", text: "Tsunagu turns one link into a page that takes payment for anything: tips, a shop, memberships, invoices, paid questions and group orders. Every payment moves from the payer's pocket to the creator's in seconds over the Fiber Network on CKB. In a group order, everyone's money waits in their own pocket and is charged all at once, only when the order fills." },
  { id: "name", label: "The name", text: "Tsunagu (つなぐ) is Japanese for \"to tie together\". It is said tsoo-NAH-goo, and written with a capital T." },
] as const;

const FILES = [
  { href: "/brand/tsunagu-brand-kit.zip", title: "Everything", note: "All the files below in one zip" },
  { href: "/brand/tsunagu-logo.png", title: "Logo", note: "PNG, transparent, for light backgrounds" },
  { href: "/brand/tsunagu-logo-white.png", title: "Logo, white", note: "PNG, transparent, for dark backgrounds" },
  { href: "/brand/tsunagu-icon.svg", title: "Icon", note: "SVG, any size" },
  { href: "/brand/tsunagu-icon-1024.png", title: "Icon", note: "PNG, 1024 × 1024" },
  { href: "/brand/tsunagu-cast.png", title: "Characters", note: "PNG, transparent" },
  { href: "/brand/tsunagu-hero.jpg", title: "Product banner", note: "JPG, 1600 wide" },
  { href: "/brand/tsunagu-screens.jpg", title: "Real screens", note: "JPG, six app screens" },
] as const;

function Lockup({ id, dark }: { id: string; dark?: boolean }) {
  return (
    <div id={id} className={`brand-lockup${dark ? " dark" : ""}`}>
      <span lang="ja" className="brand-lockup-pill">つなぐ</span>
      <span className="display brand-lockup-word">Tsunagu</span>
    </div>
  );
}

/** The brand kit: what someone writing or posting about Tsunagu needs, in one place, all downloadable. */
export default function BrandPage() {
  return (
    <SitePage current="/brand" kicker="Brand kit" tate="ブランド" bg="var(--sakura-light)" art={<Cast />}
      title="Everything to write or post about Tsunagu"
      lede="The logo, the colours, the fonts, the characters and words ready to paste. Use them freely to write about Tsunagu, feature it, or build with it.">
      <section className="ld-section" aria-label="Downloads">
        <div className="ld-wrap">
          <ul className="brand-files">
            {FILES.map((f, i) => (
              <li key={f.href} className={i === 0 ? "brand-file-all" : undefined}>
                <a href={f.href} download><strong>{f.title}</strong><span>{f.note}</span><em aria-hidden="true">↓</em></a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <SiteSection id="logo" title="Logo" intro="The knot is two rings tied together: two pockets joined by one payment.">
        <div className="brand-logos">
          <figure className="brand-logo-tile"><img src="/brand/tsunagu-icon.svg" alt="Tsunagu icon: two linked rings on a pink tile" width={120} height={120} /><figcaption>Icon</figcaption></figure>
          <figure className="brand-logo-tile wide"><Lockup id="lockup-light" /><figcaption>Logo on light</figcaption></figure>
          <figure className="brand-logo-tile wide ink"><Lockup id="lockup-dark" dark /><figcaption>Logo on dark</figcaption></figure>
        </div>
        <ul className="brand-rules">
          <li><strong>Do</strong> leave clear space around it, at least the height of the pill.</li>
          <li><strong>Do</strong> use the dark logo on Washi or white, and the white logo on Ink.</li>
          <li><strong>Don&apos;t</strong> recolour the rings, stretch, rotate or outline the logo.</li>
        </ul>
      </SiteSection>

      <SiteSection id="colour" title="Colours" intro="Soft paper colours with one strong ink. Tap a colour to copy it.">
        <ul className="brand-swatches">
          {COLOURS.map((c) => (
            <li key={c.hex} className="brand-swatch">
              <span className="brand-chip" style={{ background: c.hex }} />
              <div className="brand-swatch-text"><strong>{c.name}</strong><span>{c.use}</span><code>{c.hex}</code></div>
              <CopyButton text={c.hex} label={`${c.name} ${c.hex}`} />
            </li>
          ))}
        </ul>
      </SiteSection>

      <SiteSection id="type" title="Type" intro="All three are free under the SIL Open Font License, on Google Fonts.">
        <ul className="brand-type">
          {TYPE.map((t) => (
            <li key={t.name}>
              <p className={`brand-type-sample ${t.cls}`}>{t.sample}</p>
              <div><strong>{t.name}</strong><span>{t.role}</span></div>
            </li>
          ))}
        </ul>
      </SiteSection>

      <SiteSection id="cast" title="Characters" intro="The bunny with the red bow leads; the cat, the sprout and the water drop are her friends. The red thread ties them together.">
        <div className="brand-cast-tile"><Cast id="cast-export" /></div>
      </SiteSection>

      <SiteSection id="words" title="Words ready to paste">
        <ul className="brand-words">
          {WORDS.map((w) => (
            <li key={w.id}>
              <div className="brand-words-head"><strong>{w.label}</strong><CopyButton text={w.text} label={w.label} /></div>
              <p>{w.text}</p>
            </li>
          ))}
        </ul>
        <p className="site-note"><strong>Links:</strong> <a href="https://mytsunagu.online">mytsunagu.online</a> · <a href="https://x.com/usetsunagu" target="_blank" rel="noopener noreferrer">@usetsunagu on X</a> · <a href="https://github.com/Pratiikpy/tsunagu" target="_blank" rel="noopener noreferrer">GitHub</a> · <a href="/proof">See it work</a></p>
      </SiteSection>
    </SitePage>
  );
}
