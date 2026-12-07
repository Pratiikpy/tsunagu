import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatAmount, formatTotals, HOLD_GRACE_MS, sumByAsset } from "@tsunagu/core";
import { heldForFan } from "@/lib/campaigns";
import { currentUser } from "@/lib/server";
import { ICONS as POCKET } from "../../_boards/F_Pocket";
import { Svg } from "../../_ui/Svg";

export const metadata: Metadata = { title: "Held for you" };

const WHEN = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

/** Everything held for this person (design board F_HeldList): none of it sent yet. */
export default async function HeldPage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const held = await heldForFan(user.id);
  const total = sumByAsset(held.map((h) => ({ assetId: h.assetId, amount: BigInt(h.paid) })));
  return (
    <div className="phone pocket-page">
      <header className="pocket-scene" style={{ height: 226 }}>
        <img src="/art/boardfheldlist-1.svg" alt="" />
        <img src="/art/boardfheldlist-2.svg" alt="" />
        <Link href="/pocket" aria-label="Back to your pocket" className="round-btn press top-left"><Svg svg={POCKET[0]} /></Link>
        <span lang="ja" aria-hidden="true" className="tate-tag display">預かり</span>
      </header>
      <main className="pocket-body">
        <div>
          <h1 className="display" style={{ margin: 0, fontSize: 22 }}>Held for you</h1>
          <p className="sub" style={{ margin: 0 }} data-testid="held-total">{formatTotals(total)} in {held.length} {held.length === 1 ? "thing" : "things"} · none of it sent yet</p>
        </div>
        {held.length === 0 && <div className="card"><p className="lead" style={{ margin: 0 }}>Nothing is held right now.</p></div>}
        {held.map((h) => (
          <Link key={h.campaignId} href={`/${h.handle}/order/${h.campaignId}`} className="card press" style={{ textDecoration: "none", color: "var(--ink)", gap: 6 }} data-testid="held-item">
            <div className="kv"><strong style={{ textAlign: "left" }}>{h.title}</strong><span className="display">{formatAmount(BigInt(h.paid), h.assetId)}</span></div>
            <span className="stamp" style={{ alignSelf: "flex-start" }}>{h.status === "held" ? "Held" : "On its way"}</span>
            <span className="sub">{h.joined} of {h.target} joined · waits for {h.target} people to join</span>
            <span className="sub">Else back by itself {WHEN.format(new Date(Date.parse(h.deadline)))}</span>
          </Link>
        ))}
        <p className="hint">Money is never held more than {Math.round(12 + HOLD_GRACE_MS / 86_400_000)} days. After that it always comes back by itself.</p>
      </main>
    </div>
  );
}
