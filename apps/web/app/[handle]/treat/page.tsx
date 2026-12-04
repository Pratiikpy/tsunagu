import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pocketSettings, rp } from "@/lib/server";
import { ICONS as TREAT } from "../../_boards/V3Treat";
import { fillPattern, plainArt, Svg } from "../../_ui/Svg";
import { findCreator } from "../data";
import { TreatSheet } from "./TreatSheet";

type Props = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await findCreator((await params).handle);
  return { title: c ? `Send ${c.name} a treat` : "Not found" };
}

/** The treat sheet (design board V3Treat). */
export default async function TreatPage({ params }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  return (
    <div className="phone sheet-page" style={{ background: "var(--sakura-light)" }}>
      <div className="sheet-backdrop"><Svg svg={fillPattern(TREAT[0])} /><img src="/art/boardv3treat-1.svg" alt="" /></div>
      <section className="sheet">
        <div className="sheet-avatar"><div className="avatar"><Svg svg={plainArt(TREAT[1])} label={`${c.name}'s avatar`} /></div></div>
        <TreatSheet handle={c.handle} name={c.name} settings={pocketSettings} rpId={rp.id} closeIcon={TREAT[2]} heartIcon={TREAT[3]} />
      </section>
    </div>
  );
}
