import type { Theme } from "@tsunagu/core";
import { ICONS as LD } from "../_boards/V3Landing";
import { ICONS as PAGE } from "../_boards/V3Page";
import { CreatorAvatar } from "../_ui/CreatorAvatar";
import { Svg } from "../_ui/Svg";
import { Thread } from "../_ui/Thread";

/** The header art of each look, as on a real public page (app/[handle]/page.tsx). */
const SCENE: Record<Theme, string[]> = {
  sticker: ["/art/boardv3page-1.svg", "/art/boardv3page-2.svg"],
  mochi: ["/art/boardsthememochi-1.svg"],
  notebook: ["/art/boardsthemenotebook-1.svg"],
};

/**
 * A sample public page drawn with the product's own page markup and look styles, so the landing's
 * phones show what a page looks like in each look. The names and amounts are examples; prices are in
 * pesos, as a creator who sets a local price sets them (ADR-184).
 */
export function SamplePage({ look }: { look: Theme }) {
  return (
    <div className={`ld-sample theme-${look}`} data-theme={look}>
      <div className="page-scene">
        {SCENE[look].map((src) => <img key={src} src={src} alt="" />)}
        <span lang="ja" className="home-pill top-left">つなぐ</span>
        <span className="round-btn top-right"><Svg svg={PAGE[0]} /></span>
      </div>
      <div className="page-head">
        <CreatorAvatar avatar="bunny" label="Hana's picture" />
        <div className="page-name-row"><span className="page-name">tsunagu/hana</span></div>
        <p className="page-bio">Manila group orders for stickers and stationery from Osaka shops.</p>
      </div>
      <div className="page-blocks">
        <div className="order-card">
          <div className="kv"><span className="pill" style={{ background: "var(--yuzu-light)" }}>Group order <span lang="ja">みんなで</span></span><span className="sub">4 days left</span></div>
          <div className="ld-order-title"><Svg svg={LD[3]} /><span className="ld-ot">Sticker sheet set, batch 3</span><span className="display">₱350</span></div>
          <Thread joined={23} target={30} />
          <div className="kv" style={{ fontSize: 13.5 }}><strong>23 of 30 joined</strong><span className="sub">7 more and it happens</span></div>
          <span className="cta">Join for ₱350</span>
          <span className="sub" style={{ textAlign: "center" }}>Held, not sent. Not enough people by Sunday? It goes back to you.</span>
        </div>
        <div className="block-row"><span className="tile" style={{ background: "var(--sakura-light)" }}><Svg svg={LD[5]} /></span><span className="grow">Send Hana a treat</span><span className="display" style={{ fontSize: 14 }}>from ₱20</span></div>
        <div className="block-row"><span className="tile" style={{ background: "var(--fuji-light)" }}><Svg svg={LD[6]} /></span><span className="grow">Unlock: packing day vlog</span><span className="display" style={{ fontSize: 14 }}>₱50</span></div>
        <div className="wall-teaser"><span className="wall-teaser-title">Thank-you wall</span><p className="wall-one"><strong>aiko</strong> joined batch 3: &ldquo;can&apos;t wait for these!&rdquo;</p></div>
      </div>
    </div>
  );
}

/** A sample page inside a phone, scaled from the page's own 390 px width. */
export function SamplePhone({ look, size }: { look: Theme; size: "hero" }) {
  return (
    <div className={`ld-phone ${size}`} aria-hidden="true" inert>
      <div className="ld-screen"><SamplePage look={look} /></div>
    </div>
  );
}
