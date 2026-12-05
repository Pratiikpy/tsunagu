"use client";

import { formatCkb } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { CampaignView } from "@/lib/campaigns";
import { joinGroupOrder } from "@/lib/group-order-client";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { ICONS as JOIN } from "../../../_boards/V3Join";
import { Svg } from "../../../_ui/Svg";
import { Thread } from "../../../_ui/Thread";

type Props = { view: CampaignView; place: { status: string; position: number } | null; signedIn: boolean; isCreator: boolean; settings: PocketSettings; rpId: string };
const WHEN = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
const POLL_MS = 3000;

export function JoinOrder({ view, place, signedIn, isCreator, settings, rpId }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const price = BigInt(view.unitPrice);
  const closes = WHEN.format(new Date(view.deadline));
  const open = (view.status === "open" || view.status === "filled") && Date.parse(view.deadline) > Date.now();
  const mine = place?.status;

  // While this person's money is on its way or held, keep the page current.
  useEffect(() => {
    if (mine !== "joining" && mine !== "held") return;
    const t = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [mine, router]);

  // Dev chain only: lets the end-to-end test join with a pledge that will not open (blame path).
  useEffect(() => {
    if (!settings.devChain) return;
    (window as unknown as { __tsunaguJoinDishonestly?: () => Promise<void> }).__tsunaguJoinDishonestly = () => handleJoin(false);
  });

  async function handleJoin(honest = true) {
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new Error("Set up your pocket first, then come back to join.");
      const have = (await pocket.balance())?.spendable ?? 0n;
      if (have < price) throw new Error(`Your pocket has ${formatCkb(have)} CKB; this needs ${formatCkb(price)} CKB. Add money first.`);
      setStep("Holding your money…");
      await joinGroupOrder(pocket, view.id, honest);
      setStep(null);
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(e instanceof Error ? e.message : "That didn't work. Nothing was taken; try again.");
    }
  }

  const header = (
    <header className="sheet-backdrop-static">
      <img src="/art/boardv3join-1.svg" alt="" />
      <Link href={`/${view.handle}`} aria-label={`Back to ${view.creatorName}'s page`} className="round-btn press top-left"><Svg svg={JOIN[2]} /></Link>
    </header>
  );

  if (mine === "held" || mine === "joining" || mine === "paid" || mine === "refunded" || mine === "failed") {
    const paid = mine === "paid";
    const back = mine === "refunded" || mine === "failed";
    return (
      <>
        {header}
        <main className="pocket-body" style={{ gap: 14 }}>
          <div data-testid={`order-${paid ? "paid" : back ? "returned" : "held"}`}>
            <span className={`pill ${paid ? "ok" : back ? "no" : "wait"}`}>{paid ? "Paid 支払済" : back ? "Returned" : mine === "joining" ? "On its way" : "Held 預かり"}</span>
            <h1 className="display" style={{ margin: "6px 0 0", fontSize: 22 }}>
              {paid ? "It filled! Your order is on." : back ? "It didn't happen, so your money came back" : "You're in! Your money is safe."}
            </h1>
          </div>
          <div className="card" style={{ gap: 10 }}>
            <strong>{view.title}</strong>
            <Thread joined={view.joined} target={view.target} {...(paid || back ? {} : { you: place?.position })} />
            <div className="kv"><span>{view.joined} of {view.target} linked</span><strong>{formatCkb(price)} CKB</strong></div>
            {!paid && !back && <span className="sub">Closes {closes}. If {view.target} people join, everyone is charged together. If not, your {formatCkb(price)} CKB comes back by itself.</span>}
            {paid && <span className="sub">Everyone was charged together. {view.creatorName} has your payment.</span>}
            {back && <span className="sub">Nobody was charged. Your {formatCkb(price)} CKB goes back to your pocket; it shows there as soon as you next open it.</span>}
          </div>
          <Link href={`/${view.handle}`} className="btn second plain">Back to {view.creatorName}&apos;s page</Link>
        </main>
      </>
    );
  }

  return (
    <>
      {header}
      <main className="pocket-body" style={{ gap: 14 }}>
        <div>
          <h1 className="display" style={{ margin: 0, fontSize: 22 }}>Join {view.creatorName}&apos;s group order</h1>
          <span className="sub">Closes {closes}</span>
        </div>
        <div className="card" style={{ gap: 10 }}>
          <div className="kv"><strong style={{ fontSize: 16, textAlign: "left" }}>{view.title}</strong><span className="display">{formatCkb(price)} CKB</span></div>
          {view.description && <p className="sub" style={{ margin: 0 }}>{view.description}</p>}
          <Thread joined={view.joined} target={view.target} />
          <div className="kv"><span>{view.joined} of {view.target} linked</span><span className="sub">{Math.max(0, view.target - view.joined)} more and it happens</span></div>
        </div>
        <div className="card how-money" style={{ gap: 8 }}>
          <strong>What happens to your money</strong>
          <span><Svg svg={JOIN[5]} /> <b>Held now.</b> Set aside, not sent to {view.creatorName}.</span>
          <span><Svg svg={JOIN[6]} /> {view.target} people join: everyone is charged together.</span>
          <span><Svg svg={JOIN[7]} /> Not enough by {closes}: it comes back by itself.</span>
        </div>
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {error && <div className="alert" role="alert">{error}{/Add money/.test(error) && <> <Link href="/pocket/add">Add money</Link></>}</div>}
        {isCreator ? <p className="hint">This is your order. Manage it from your home.</p>
          : !open ? <div className="alert">This order has closed.</div>
          : !signedIn ? <Link href={`/start`} className="btn">Get a Tsunagu pocket to join</Link>
          : <button type="button" className="btn" disabled={Boolean(step)} onClick={() => handleJoin()}><Svg svg={JOIN[9]} />Hold {formatCkb(price)} CKB and join</button>}
        <p className="hint">{view.creatorName} is paid only if {view.target} people join.</p>
      </main>
    </>
  );
}
