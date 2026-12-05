import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { ICONS as ADD } from "../../_boards/V3AddBlock";
import { CreatorNav } from "../../_ui/CreatorNav";
import { Svg } from "../../_ui/Svg";
import { AddTipJar } from "./AddTipJar";

export const metadata: Metadata = { title: "Add a block" };

/**
 * Add a block (design board V3AddBlock). Only blocks that work end to end are offered; the unlock,
 * reply-or-refund, membership and split blocks appear here as each one ships.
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
        <AddTipJar heart={ADD[3]} plus={ADD[4]} />
      </main>
      <CreatorNav current="add" handle={user.handle} />
    </div>
  );
}
