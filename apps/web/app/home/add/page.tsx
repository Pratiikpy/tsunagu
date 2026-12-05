import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { ICONS as ADD } from "../../_boards/V3AddBlock";
import { CreatorNav } from "../../_ui/CreatorNav";
import { Svg } from "../../_ui/Svg";
import { AddAsk } from "./AddAsk";
import { AddTipJar } from "./AddTipJar";
import { AddUnlock } from "./AddUnlock";
import { AddShop } from "./AddShop";
import { AddClub } from "./AddClub";
import { AddMetered } from "./AddMetered";
import { AddApi } from "./AddApi";

export const metadata: Metadata = { title: "Add a block" };

/**
 * Add a block (design board V3AddBlock). Only blocks that work end to end are offered.
 */
export default async function AddBlockPage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  if (!user.handle) redirect("/start");
  return (
    <div className="phone">
      <header className="add-scene">
        <img src="/art/boardv3addblock-1.svg" alt="" />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={ADD[0]} /></Link>
        <div className="add-title">
          <h1 className="display">Add a block</h1>
          <p className="sub">Tap one. You can add more later.</p>
        </div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0 }}>
        <Link href="/home/orders/new" className="kind-row press" style={{ background: "var(--sakura-light)" }}>
          <span className="tile" style={{ background: "var(--white)" }}><Svg svg={ADD[1]} /></span>
          <span className="grow"><strong>Group order <span className="pill" style={{ background: "var(--yuzu-light)", fontFamily: "var(--font-body)", fontWeight: 900 }}>Popular</span></strong><span className="sub">Only happens if enough people join. Refunds itself.</span></span>
          <Svg svg={ADD[2]} />
        </Link>
        <Link href="/home/goals/new" className="kind-row press">
          <span className="tile" style={{ background: "var(--fuji-light)" }}><Svg svg={ADD[9]} /></span>
          <span className="grow"><strong>Funding goal</strong><span className="sub">Everyone is charged only if the goal is reached.</span></span>
          <Svg svg={ADD[10]} />
        </Link>
        <AddTipJar heart={ADD[3]} plus={ADD[4]} />
        <AddApi icon={ADD[9] ?? ADD[3]} plus={ADD[4]} />
        <AddMetered icon={ADD[8] ?? ADD[3]} plus={ADD[4]} />
        <AddClub icon={ADD[7] ?? ADD[3]} plus={ADD[4]} />
        <AddShop icon={ADD[6] ?? ADD[3]} plus={ADD[4]} />
        <AddUnlock icon={ADD[5] ?? ADD[3]} plus={ADD[4]} />
        <AddAsk icon={ADD[11] ?? ADD[3]} plus={ADD[4]} settings={pocketSettings} rpId={rp.id} />
      </main>
      <CreatorNav current="add" handle={user.handle} />
    </div>
  );
}
