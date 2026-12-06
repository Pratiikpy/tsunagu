"use client";

import { formatAmount, formatCkb, platformFee } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CampaignView } from "@/lib/campaigns";
import { closeGroupOrder, confirmGroupOrder } from "@/lib/group-order-client";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { ICONS as DETAIL } from "../../../_boards/C_OrderDetail";
import { Svg } from "../../../_ui/Svg";
import { AmountBar } from "../../../_ui/AmountBar";
import { LocalTime } from "../../../_ui/LocalTime";
import { Thread } from "../../../_ui/Thread";

interface Joiner { name: string; status: string; at: string; blamed: boolean; amount: string | null }
type Props = { view: CampaignView; joiners: Joiner[]; settings: PocketSettings; rpId: string };

const STAMP: Record<string, string> = { joining: "Joining", held: "Held", paid: "Paid", refunded: "Returned", failed: "Failed" };
const WHEN = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

export function OrderDetail({ view, joiners, settings, rpId }: Props) {
  const fmt = (v: bigint) => formatAmount(v, view.assetId);
  const router = useRouter();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const price = BigInt(view.unitPrice);
  const isGoal = view.kind === "goal" && view.targetAmount !== null;
  const held = isGoal ? BigInt(view.heldAmount) : price * BigInt(view.joined);
  const { fee, payeeAmount } = held > 0n ? platformFee(held, settings.platformFeeBasisPoints) : { fee: 0n, payeeAmount: 0n };
  const deadline = new Date(view.deadline);
  const s = view.status;

  async function withPocket(label: string, action: (p: NonNullable<Awaited<ReturnType<typeof getPocket>>>) => Promise<void>) {
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId) throw new Error("Open your pocket on this device first.");
      setStep(label);
      await action(pocket);
      setStep(null);
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
  }

  const handleConfirm = () => withPocket("Charging everyone together… keep this page open until it finishes.", async (p) => {
    const out = await confirmGroupOrder(p, view.id);
    const failed = out.filter((o) => o.outcome !== "settled").length;
    if (failed) setError(`${failed} payment${failed === 1 ? "" : "s"} could not be taken and went back to the joiner.`);
  });
  const handleClose = () => withPocket("Giving everyone's money back…", async (p) => { await closeGroupOrder(p, view.id); });

  return (
    <div className="phone">
      <header className="edit-scene" style={{ height: 152, background: "var(--matcha-light)" }}>
        <img src="/art/boardcorderdetail-1.svg" alt="" />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={DETAIL[0]} /></Link>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        <div>
          <span className={`pill ${s === "complete" ? "ok" : s === "refunded" || s === "closing" ? "no" : "wait"}`} data-testid="order-status">{STATUS[s]}</span>
          <h1 className="display" style={{ margin: "6px 0 0", fontSize: 21, lineHeight: 1.25, overflowWrap: "anywhere" }}>{view.title}</h1>
          <span lang="ja" className="sub">みんなで買う</span>
        </div>
        <div className="card" style={{ gap: 10 }}>
          {isGoal ? <AmountBar held={held} target={BigInt(view.targetAmount as string)} /> : <Thread joined={view.joined} target={view.target} />}
          <div className="kv"><strong data-testid="order-count">{isGoal ? `${formatCkb(held)} of ${fmt(BigInt(view.targetAmount as string))}` : `${view.joined} of ${view.target}`}</strong><span>{fmt(held)} {s === "complete" || s === "partial" ? "paid" : "held"}</span></div>
          {(s === "open" || s === "filled") && <p className="sub" style={{ margin: 0 }}>Closes {WHEN.format(deadline)}. Not full by then? Everyone is refunded by itself.</p>}
        </div>
        {s === "filled" && (
          <div className="card" style={{ gap: 8, background: "var(--yuzu-light)" }} data-testid="order-filled">
            <strong className="display" style={{ fontSize: 17 }}>It&apos;s full! まんいん</strong>
            <div className="kv"><span>{isGoal ? `Held from ${view.joined} supporters` : `Held, ${view.joined} × ${fmt(price)}`}</span><strong>{fmt(held)}</strong></div>
            <div className="kv"><span>Fee, {settings.platformFeeBasisPoints / 100}% of a filled order</span><strong>− {fmt(fee)}</strong></div>
            <hr className="rule" />
            <div className="kv"><strong>You get</strong><span className="display" style={{ fontSize: 18 }}>{fmt(payeeAmount)}</span></div>
            <span className="sub">Confirm by {WHEN.format(deadline)}, or everyone is refunded. All are charged together, in one go.</span>
          </div>
        )}
        {(s === "complete" || s === "partial") && (
          <div className="card" style={{ background: "var(--matcha-light)" }} data-testid="order-done">
            <strong className="display" style={{ fontSize: 17 }}>{s === "complete" ? "Everyone's charged! おめでとう" : "Charged, with some returned"}</strong>
            <span className="sub">The money is in your pocket. Each joiner has a receipt.</span>
          </div>
        )}
        {s === "refunded" && <div className="card" data-testid="order-refunded"><strong>Closed. Everyone got their money back.</strong><span className="sub">Nobody was charged and you paid no fee.</span></div>}
        <section className="activity" aria-labelledby="joiners-title">
          <h2 id="joiners-title">Joiners{s === "open" || s === "filled" ? " · money held, not sent" : ""}</h2>
          {joiners.length === 0 ? <p className="sub">No one yet. Share your page to fill it.</p> : (
            <ul>{joiners.map((j, i) => (
              <li key={`${j.at}${i}`}><span className="grow"><span className="row-title">{j.name}</span><span className="sub">joined <LocalTime iso={j.at} style="date" />{j.blamed ? " · pledge didn't open, refunded" : ""}</span></span>
                <span className="display act-amount">{fmt(j.amount === null ? price : BigInt(j.amount))}</span><span className="stamp">{STAMP[j.status] ?? j.status}</span></li>
            ))}</ul>
          )}
        </section>
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {error && <div className="alert" role="alert">{error}</div>}
        {s === "filled" && <button type="button" className="btn" disabled={Boolean(step)} onClick={handleConfirm}>Confirm and charge everyone</button>}
        {s === "settling" && <button type="button" className="btn" disabled={Boolean(step)} onClick={handleConfirm}>Finish charging</button>}
        {s === "closing" && <button type="button" className="btn" disabled={Boolean(step)} onClick={handleClose}>Give everyone&apos;s money back now</button>}
        {(s === "open" || s === "filled") && !confirmClose && <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={() => setConfirmClose(true)}>Close early and refund everyone</button>}
        {confirmClose && (s === "open" || s === "filled") && (
          <div className="card" style={{ gap: 10 }} data-testid="close-early">
            <strong className="display" style={{ fontSize: 17 }}>Close it early?</strong>
            <span className="sub">{isGoal ? `All ${view.joined} supporters get their share back, ${fmt(held)} in all.` : `All ${view.joined} joiners get ${fmt(price)} back.`} Nobody is charged, you pay no fee, and it can&apos;t be reopened.</span>
            <button type="button" className="btn" disabled={Boolean(step)} onClick={handleClose}>Close and refund everyone</button>
            <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={() => setConfirmClose(false)}>Keep it open</button>
          </div>
        )}
        <Link href={`/${view.handle}`} className="hint">See it on your page</Link>
      </main>
    </div>
  );
}

const STATUS: Record<string, string> = { draft: "Draft", open: "Open", filled: "Full", settling: "Charging", partial: "Partly charged", complete: "Done", closing: "Refunding", refunded: "Refunded" };
