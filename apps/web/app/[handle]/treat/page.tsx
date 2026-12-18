import { blockMetadata } from "@/lib/page-previews";
import type { Metadata } from "next";
import { CreatorAvatar } from "../../_ui/CreatorAvatar";
import { notFound } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { ICONS as TREAT } from "../../_boards/V3Treat";
import { fillPattern, Svg } from "../../_ui/Svg";
import { findCreator } from "../data";
import { listBlocks } from "@/lib/blocks";
import { TreatSheet, type TipJar } from "./TreatSheet";
import { resolveBlockRef } from "@/lib/short-ref";
import { acceptsLightning, lightningMinimum } from "@/lib/lightning";
import { hasPocket } from "@/lib/fan";
import { receivingNow } from "@/lib/charge";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ b?: string; pay?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ handle }, { b: ref }] = await Promise.all([params, searchParams]);
  return blockMetadata(handle, ref, "treat");
}

/** The treat sheet (design board V3Treat). */
export default async function TreatPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  // The tip jar named in the link, or the page's first one.
  const { b: ref, pay } = await searchParams;
  const wanted = await resolveBlockRef(c.id, ref);
  const live = await listBlocks(c.id, { liveOnly: true });
  const block = (wanted ? live.find((b) => b.id === wanted) : undefined) ?? live[0];
  if (!block) notFound();
  // The creator's own prices, when she set them in her money: fans see them beside today's amount.
  const listed = block.local?.fields.amounts;
  const localAmounts = block.local && Array.isArray(listed) && listed.length === block.config.amounts.length
    ? { currency: block.local.currency, minor: listed.map(String) } : null;
  const jar: TipJar = {
    id: block.id, title: block.title, amounts: block.config.amounts.map(String),
    anyAmount: block.config.anyAmount, messages: block.config.messages, thankYou: block.config.thankYou, asset: block.asset,
    ...(localAmounts ? { local: localAmounts } : {}),
  };
  const user = await currentUser();
  const lightning = user?.id !== c.id && await acceptsLightning(c.id);
  const lightningMin = lightning ? await lightningMinimum(block.asset) : null;
  const pocketed = user ? await hasPocket(user.id) : false;
  const online = await receivingNow(c.id);
  return (
    <div className={`phone sheet-page fit-sheet treat-page theme-${c.theme}`} style={{ background: "var(--sakura-light)" }}>
      <div className="sheet-backdrop"><Svg svg={fillPattern(TREAT[0])} /><img src="/art/boardv3treat-1.svg" alt="" /></div>
      <section className="sheet">
        <div className="sheet-avatar"><CreatorAvatar avatar={c.avatar} label={`${c.name}'s picture`} /></div>
        <TreatSheet signedIn={Boolean(user)} hasPocket={pocketed} lightning={lightning} lightningMin={lightningMin?.toString() ?? null} lightningFirst={pay === "lightning"} online={online} handle={c.handle} name={c.name} jar={jar} settings={pocketSettings} rpId={rp.id} closeIcon={TREAT[2]} heartIcon={TREAT[3]} />
      </section>
    </div>
  );
}
