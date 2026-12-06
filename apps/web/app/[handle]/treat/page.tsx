import type { Metadata } from "next";
import { CreatorAvatar } from "../../_ui/CreatorAvatar";
import { notFound } from "next/navigation";
import { pocketSettings, rp } from "@/lib/server";
import { ICONS as TREAT } from "../../_boards/V3Treat";
import { fillPattern, Svg } from "../../_ui/Svg";
import { findCreator } from "../data";
import { listBlocks } from "@/lib/blocks";
import { TreatSheet, type TipJar } from "./TreatSheet";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ b?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await findCreator((await params).handle);
  return { title: c ? `Send ${c.name} a treat` : "Not found" };
}

/** The treat sheet (design board V3Treat). */
export default async function TreatPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  // The tip jar named in the link, or the page's first one.
  const wanted = (await searchParams).b;
  const live = await listBlocks(c.id, { liveOnly: true });
  const block = (wanted ? live.find((b) => b.id === wanted) : undefined) ?? live[0];
  if (!block) notFound();
  const jar: TipJar = {
    id: block.id, title: block.title, amounts: block.config.amounts.map(String),
    anyAmount: block.config.anyAmount, messages: block.config.messages, thankYou: block.config.thankYou, asset: block.asset,
  };
  return (
    <div className={`phone sheet-page theme-${c.theme}`} style={{ background: "var(--sakura-light)" }}>
      <div className="sheet-backdrop"><Svg svg={fillPattern(TREAT[0])} /><img src="/art/boardv3treat-1.svg" alt="" /></div>
      <section className="sheet">
        <div className="sheet-avatar"><CreatorAvatar avatar={c.avatar} label={`${c.name}'s picture`} /></div>
        <TreatSheet handle={c.handle} name={c.name} jar={jar} settings={pocketSettings} rpId={rp.id} closeIcon={TREAT[2]} heartIcon={TREAT[3]} />
      </section>
    </div>
  );
}
