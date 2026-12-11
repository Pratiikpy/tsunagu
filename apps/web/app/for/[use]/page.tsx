import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { USE_ART } from "../../_landing/art/heroes";
import { SiteCards, SitePage, SiteSection, SiteSteps } from "../../_landing/SiteChrome";
import { USES, UseLinks, useBySlug } from "../uses";

export function generateStaticParams() {
  return USES.map((u) => ({ use: u.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ use: string }> }): Promise<Metadata> {
  const u = useBySlug((await params).use);
  return u ? { title: u.name, description: `${u.who}: ${u.lede}` } : { title: "Not found" };
}

export default async function UsePage({ params }: { params: Promise<{ use: string }> }) {
  const u = useBySlug((await params).use);
  if (!u) notFound();
  const Art = USE_ART[u.slug];
  return (
    <SitePage current="/for" kicker={`For ${u.who.toLowerCase()}`} tate={u.tate} title={u.title} lede={u.lede} bg={u.bg} art={Art ? <Art /> : undefined}>
      <SiteSection id="blocks" title="What you can add">
        <SiteCards items={u.blocks.map((b) => ({ ...b, bg: u.bg, mark: b.mark ?? u.mark }))} />
      </SiteSection>
      <SiteSection id="steps" title="How it goes">
        <SiteSteps steps={u.steps} />
      </SiteSection>
      <SiteSection id="why" title="Why it works">
        <ul className="ld-facts">
          {u.good.map((g) => <li key={g}><span className="ld-fact-icon" aria-hidden="true">✓</span><div><strong>{g}</strong></div></li>)}
        </ul>
        {u.note && <p className="site-note" data-testid="use-note">{u.note}</p>}
      </SiteSection>
      <SiteSection id="more" title="Other ways to use it">
        <UseLinks except={u.slug} />
      </SiteSection>
    </SitePage>
  );
}
