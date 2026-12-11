import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { ICONS as ADD } from "../../_boards/V3AddBlock";
import { CreatorNav } from "../../_ui/CreatorNav";
import { Svg } from "../../_ui/Svg";
import { SceneImg, tileVar } from "../../_ui/SceneArt";
import { BLOCK_ICON, TOOL_ICON } from "../../_ui/kindIcons";
import { AddAsk } from "./AddAsk";
import { AddLink } from "./AddLink";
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
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  return (
    <div className="phone">
      <header className="add-scene" style={tileVar("/art/boardv3addblock-1.svg")}>
        <SceneImg art="/art/boardv3addblock-1.svg" />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={ADD[0]} /></Link>
        <div className="add-title">
          <h1 className="display">Add a block</h1>
          <p className="sub">Tap one. You can add more later.</p>
        </div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0 }}>
        <Link href="/home/orders/new" className="kind-row press" style={{ background: "var(--sakura-light)" }}>
          <span className="tile" style={{ background: "var(--white)" }}><Svg svg={BLOCK_ICON.group_order} /></span>
          <span className="grow"><strong>Group order <span className="pill" style={{ background: "var(--yuzu-light)", fontFamily: "var(--font-body)", fontWeight: 900 }}>Popular</span></strong><span className="sub">Only happens if enough people join. Refunds itself.</span></span>
          <Svg svg={ADD[2]} />
        </Link>
        {/* What most creators start with first; apps and pay-as-you-go stories under "More ways" (creator audit P2-19). */}
        <AddTipJar heart={BLOCK_ICON.tip} plus={ADD[4]} />
        <AddShop icon={BLOCK_ICON.shop_item} plus={ADD[4]} />
        <AddUnlock icon={BLOCK_ICON.unlock} plus={ADD[4]} />
        <AddClub icon={BLOCK_ICON.membership} plus={ADD[4]} />
        <AddAsk icon={BLOCK_ICON.ask} plus={ADD[4]} settings={pocketSettings} rpId={rp.id} />
        <AddLink icon={BLOCK_ICON.link} plus={ADD[4]} />
        <Link href="/home/goals/new" className="kind-row press">
          <span className="tile" style={{ background: "var(--fuji-light)" }}><Svg svg={BLOCK_ICON.goal} /></span>
          <span className="grow"><strong>Funding goal</strong><span className="sub">Everyone is charged only if the goal is reached.</span></span>
          <Svg svg={ADD[10]} />
        </Link>
        {/* Not blocks on the page, but ways to get paid people look for here (audit 02, F-11). */}
        <Link href="/home/invoices/new" className="kind-row press" data-testid="add-invoice">
          <span className="tile" style={{ background: "var(--matcha-light)" }}><Svg svg={TOOL_ICON.invoice} /></span>
          <span className="grow"><strong>Invoice</strong><span className="sub">A bill for a client, with its own pay link. It isn&apos;t shown on your page.</span></span>
          <Svg svg={ADD[10]} />
        </Link>
        <h2 className="add-more-title">More ways</h2>
        <AddMetered icon={BLOCK_ICON.metered} plus={ADD[4]} />
        <AddApi icon={BLOCK_ICON.api_access} plus={ADD[4]} />
      </main>
      <CreatorNav current="add" handle={user.handle} />
    </div>
  );
}
