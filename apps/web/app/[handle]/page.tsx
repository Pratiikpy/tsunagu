import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ICONS as PAGE } from "../_boards/V3Page";
import { plainArt, Svg } from "../_ui/Svg";
import { findCreator, wallTeaser } from "./data";
import { ShareButton } from "./ShareButton";

type Props = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await findCreator((await params).handle);
  return c ? { title: `${c.name} on Tsunagu`, description: c.bio || `Support ${c.name} on Tsunagu.` } : { title: "Not found" };
}

/** A creator's public page (design board V3Page). Only blocks that exist are shown. */
export default async function CreatorPage({ params }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  const wall = await wallTeaser(c.id);
  return (
    <div className="phone">
      <header className="page-scene">
        <img src="/art/boardv3page-1.svg" alt="" />
        <img src="/art/boardv3page-2.svg" alt="" />
        <Link href="/" aria-label="Tsunagu home" className="home-pill press top-left"><span lang="ja">つなぐ</span></Link>
        <ShareButton name={c.name} icon={PAGE[0]} />
      </header>
      <section className="page-head">
        <div className="avatar"><Svg svg={plainArt(PAGE[1])} label={`${c.name}'s avatar`} /></div>
        <h1 className="page-name">tsunagu/{c.handle}</h1>
        {c.bio && <p className="page-bio">{c.bio}</p>}
      </section>
      <main className="page-blocks">
        <Link href={`/${c.handle}/treat`} className="block-row press">
          <span className="tile" style={{ background: "var(--sakura-light)" }}><Svg svg={PAGE[6]} /></span>
          <span className="grow">Send {c.name} a treat</span>
          <span className="display" style={{ fontSize: 14 }}>from 1 CKB</span>
        </Link>
        <div className="wall-teaser">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontWeight: 900, fontSize: 13.5 }}>Thank-you wall</span>
            {wall.total > 0 && <Link href={`/${c.handle}/wall`} className="see-all">See all {wall.total}</Link>}
          </div>
          {wall.latest ? (
            <p data-testid="wall-latest"><strong>{wall.latest.from}</strong>: &ldquo;{wall.latest.body}&rdquo;</p>
          ) : (
            <p style={{ color: "var(--sub)" }}>Notes from supporters show up here. Be the first.</p>
          )}
        </div>
      </main>
      <footer className="page-foot">
        <Link href="/start">Get your own Tsunagu link</Link>
      </footer>
    </div>
  );
}
