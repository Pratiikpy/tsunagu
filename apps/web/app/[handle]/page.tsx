import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatCkb, type Theme } from "@tsunagu/core";
import { listBlocks } from "@/lib/blocks";
import { campaignView, liveCampaignIds } from "@/lib/campaigns";
import { Thread } from "../_ui/Thread";
import { ICONS as PAGE } from "../_boards/V3Page";
import { plainArt, Svg } from "../_ui/Svg";
import { findCreator, wallTeaser } from "./data";
import { ShareButton } from "./ShareButton";

type Props = { params: Promise<{ handle: string }> };

/** Header art per look (design boards V3Page, S_ThemeMochi, S_ThemeNotebook). */
const SCENE: Record<Theme, string[]> = {
  sticker: ["/art/boardv3page-1.svg", "/art/boardv3page-2.svg"],
  mochi: ["/art/boardsthememochi-1.svg"],
  notebook: ["/art/boardsthemenotebook-1.svg"],
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await findCreator((await params).handle);
  return c ? { title: `${c.name} on Tsunagu`, description: c.bio || `Support ${c.name} on Tsunagu.` } : { title: "Not found" };
}

/** A creator's public page: their live blocks in their order, in the look they chose. */
export default async function CreatorPage({ params }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  const [blocks, wall, orderIds] = await Promise.all([listBlocks(c.id, { liveOnly: true }), wallTeaser(c.id), liveCampaignIds(c.id)]);
  const orders = (await Promise.all(orderIds.map((id) => campaignView(id)))).filter((o) => o !== null);
  const empty = blocks.length === 0 && orders.length === 0;
  return (
    <div className={`phone theme-${c.theme}`} data-theme={c.theme}>
      <header className="page-scene">
        {(empty ? ["/art/boardfempty-1.svg", "/art/boardfempty-2.svg"] : SCENE[c.theme]).map((src) => <img key={src} src={src} alt="" />)}
        <Link href="/" aria-label="Tsunagu home" className="home-pill press top-left"><span lang="ja">つなぐ</span></Link>
        <ShareButton name={c.name} icon={PAGE[0]} />
      </header>
      <section className="page-head">
        <div className="avatar"><Svg svg={plainArt(PAGE[1])} label={`${c.name}'s avatar`} /></div>
        <div className="page-name-row">
          <h1 className="page-name">tsunagu/{c.handle}</h1>
          {empty && <span className="pill ok">New page</span>}
        </div>
        {c.bio && <p className="page-bio">{c.bio}</p>}
      </section>
      <main className="page-blocks">
        {empty ? (
          <div className="card empty-card" data-testid="page-empty">
            <img src="/art/boardfempty-3.svg" alt="" width={306} height={116} style={{ alignSelf: "center", maxWidth: "100%", height: "auto" }} />
            <h2 className="display" style={{ margin: 0, fontSize: 19, textAlign: "center" }}>Nothing here yet</h2>
            <p className="sub" style={{ margin: 0, textAlign: "center" }}>{c.name} hasn&apos;t added anything to buy or support. New pages usually fill up within a few days.</p>
          </div>
        ) : (
          <>
          {orders.map((o) => {
            const left = Math.max(0, Math.ceil((Date.parse(o.deadline) - Date.now()) / 86_400_000));
            return (
              <Link key={o.id} href={`/${c.handle}/order/${o.id}`} className="order-card press" data-testid="order-card">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <span className="pill" style={{ background: "var(--yuzu-light)" }}>Group order <span lang="ja">みんなで</span></span>
                  <span className="sub">{o.status === "filled" ? "Full!" : `${left} day${left === 1 ? "" : "s"} left`}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h2>{o.title}</h2>
                  <span className="display" style={{ fontSize: 17, whiteSpace: "nowrap" }}>{formatCkb(BigInt(o.unitPrice))} CKB</span>
                </div>
                <Thread joined={o.joined} target={o.target} />
                <div className="kv" style={{ fontSize: 13.5 }}><strong>{o.joined} of {o.target} linked</strong><span className="sub">{o.status === "filled" ? "It's happening" : `${Math.max(0, o.target - o.joined)} more and it happens`}</span></div>
                <span className="cta">Join for {formatCkb(BigInt(o.unitPrice))} CKB</span>
                <span className="sub" style={{ textAlign: "center" }}>Held, not sent. Not enough people? It comes back by itself.</span>
              </Link>
            );
          })}
          {blocks.map((b) => {
            const from = b.config.amounts[0];
            return (
              <Link key={b.id} href={`/${c.handle}/treat?b=${b.id}`} className="block-row press">
                <span className="tile" style={{ background: "var(--sakura-light)" }}><Svg svg={PAGE[6]} /></span>
                <span className="grow">{b.title}</span>
                <span className="display" style={{ fontSize: 14 }}>{from !== undefined ? `from ${formatCkb(from)} CKB` : "any amount"}</span>
              </Link>
            );
          })}
          </>
        )}
        <div className="wall-teaser">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontWeight: 900, fontSize: 13.5 }}>Thank-you wall</span>
            {wall.total > 0 && <Link href={`/${c.handle}/wall`} className="see-all">See all {wall.total}</Link>}
          </div>
          {wall.latest ? (
            <p data-testid="wall-latest"><strong>{wall.latest.from}</strong>: &ldquo;{wall.latest.body}&rdquo;</p>
          ) : (
            <p style={{ color: "var(--sub)" }}>No notes yet. Supporters&apos; notes will hang here on the red thread.</p>
          )}
        </div>
      </main>
      <footer className="page-foot">
        <Link href="/start">Get your own Tsunagu link</Link>
      </footer>
    </div>
  );
}
