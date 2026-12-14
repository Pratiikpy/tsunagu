import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import Link from "next/link";
import { tileVar } from "../../_ui/SceneArt";
import { redirect } from "next/navigation";
import { formatAmount, formatTotals, MAX_HOLD_DAYS, sumByAsset } from "@tsunagu/core";
import { heldForFan, releaseDeadJoins } from "@/lib/campaigns";
import { currentUser } from "@/lib/server";
import { waitingForFan } from "@/lib/fan";
import { ICONS as POCKET } from "../../_boards/F_Pocket";
import { Svg } from "../../_ui/Svg";
import { LocalTime } from "../../_ui/LocalTime";

export const metadata: Metadata = { title: "Held for you" };

/** Everything held for this person (design board F_HeldList): none of it sent yet. */
export default async function HeldPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  await releaseDeadJoins({ payerUserId: user.id }).catch(() => undefined);
  const [held, waiting] = await Promise.all([heldForFan(user.id), waitingForFan(user.id)]);
  // Held for an order, goal or question, and sent while its creator was away (F-13): none of it reached anyone yet.
  const total = sumByAsset([...held.map((h) => ({ assetId: h.assetId, amount: BigInt(h.paid) })), ...waiting.map((w) => ({ assetId: w.assetId, amount: BigInt(w.amount) }))]);
  const count = held.length + waiting.length;
  return (
    <div className="phone pocket-page">
      <header className="pocket-scene" style={{ height: 226, ...tileVar("/art/boardfheldlist-1.svg") }}>
        <img src="/art/boardfheldlist-1.svg" alt="" />
        <img src="/art/boardfheldlist-2.svg" alt="" />
        <Link href="/pocket" aria-label="Back to your pocket" className="round-btn press top-left"><Svg svg={POCKET[0]} /></Link>
        <span lang="ja" aria-hidden="true" className="tate-tag display">預かり</span>
      </header>
      <main className="pocket-body">
        <div>
          <h1 className="display" style={{ margin: 0, fontSize: 22 }}>Held for you</h1>
          <p className="sub" style={{ margin: 0 }} data-testid="held-total">{formatTotals(total)} in {count} {count === 1 ? "thing" : "things"} · none of it sent yet</p>
        </div>
        {waiting.map((w) => (
          <Link key={w.id} href={`/${w.handle}`} className="card press" style={{ textDecoration: "none", color: "var(--ink)", gap: 6 }} data-testid="waiting-item">
            <div className="kv"><strong style={{ textAlign: "left" }}>{w.what}</strong><span className="display">{formatAmount(BigInt(w.amount), w.assetId)}</span></div>
            <span className="stamp" style={{ alignSelf: "flex-start" }}>On its way</span>
            <span className="sub">Waits for {w.creator} to come online, then turns Paid when they accept it</span>
            {w.returnsAt && <span className="sub">Released back to you if not accepted by <LocalTime iso={w.returnsAt} /></span>}
          </Link>
        ))}
        {count === 0 && <div className="card"><p className="lead" style={{ margin: 0 }}>Nothing is held right now.</p></div>}
        {held.map((h) => (
          <Link key={h.campaignId} href={`/${h.handle}/order/${h.campaignId}`} className="card press" style={{ textDecoration: "none", color: "var(--ink)", gap: 6 }} data-testid="held-item">
            <div className="kv"><strong style={{ textAlign: "left" }}>{h.title}</strong><span className="display">{formatAmount(BigInt(h.paid), h.assetId)}</span></div>
            {h.closed ? (
              <>
                {/* Closed without going ahead: it goes back when the creator's pocket signs it, or at the hold's own lock time (ADR-202). */}
                <span className="stamp" style={{ alignSelf: "flex-start" }} data-testid="held-returning">Coming back</span>
                <span className="sub">{h.kind === "ask" ? "Not answered in time" : "Didn't go ahead"} · goes back as soon as {h.handle} opens Tsunagu</span>
                <span className="sub" data-testid="held-returns-by">{h.returnsBy ? <>Or when its hold ends, by <LocalTime iso={h.returnsBy} /> at the latest</> : "Or when its hold ends, within a few days"}</span>
              </>
            ) : (
              <>
                <span className="stamp" style={{ alignSelf: "flex-start" }}>{h.status === "held" ? "Held" : "On its way"}</span>
                <span className="sub">{h.kind === "goal" ? `${h.joined} supporter${h.joined === 1 ? "" : "s"} · waits for the goal to be reached` : h.kind === "ask" ? "Waits for an answer" : `${h.joined} of ${h.target} joined · waits for ${h.target} people to join`}</span>
                <span className="sub">If not, it goes back after <LocalTime iso={new Date(Date.parse(h.deadline)).toISOString()} />, once {h.handle} opens Tsunagu, or a few days later when its hold ends</span>
              </>
            )}
          </Link>
        ))}
        <p className="hint">Every deadline is at most {MAX_HOLD_DAYS} days away. Money not used by its deadline goes back to whoever paid: as soon as the creator opens Tsunagu, or a few days later when its hold ends, and your pocket takes it in the next time you open Tsunagu. Nobody can take it.</p>
      </main>
    </div>
  );
}
