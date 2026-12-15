"use client";

import { SceneImg, tileVar } from "../../../_ui/SceneArt";
import { formatAmount, formatCkb, platformFee } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { CampaignView } from "@/lib/campaigns";
import { closeGroupOrder, confirmGroupOrder } from "@/lib/group-order-client";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { ICONS as DETAIL } from "../../../_boards/C_OrderDetail";
import { Svg } from "../../../_ui/Svg";
import { AmountBar } from "../../../_ui/AmountBar";
import { LocalTime } from "../../../_ui/LocalTime";
import { Thread } from "../../../_ui/Thread";
import { ORDER_WORDS as STATUS, paymentWord } from "../../../_ui/status-words";
import { friendlyError, PersonError } from "@/lib/person-error";
import { send } from "@/lib/send";

interface Joiner { name: string; status: string; at: string; blamed: boolean; amount: string | null; waiting?: boolean }
type Props = { view: CampaignView; joiners: Joiner[]; settings: PocketSettings; rpId: string; /** The organizer's tools, shown under the joiners (ADR-192). */ tools?: ReactNode };

/** The close-early sheet (C_CloseEarly): money goes back, no fee, link closed, final. */
const CLOSE_ICONS = {
  back: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/></svg>',
  cash: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>',
  link: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7"/></svg>',
  lock: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
};

/** Joiners listed before "See all" (C_OrderDetail shows the first few). */
const JOINERS_SHOWN = 4;

/** "1 supporter", "3 supporters". */
const people = (n: number) => `${n} supporter${n === 1 ? "" : "s"}`;

export function OrderDetail({ view, joiners, settings, rpId, tools }: Props) {
  const fmt = (v: bigint) => formatAmount(v, view.assetId);
  const router = useRouter();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [allJoiners, setAllJoiners] = useState(false);
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState(view.description);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const shownJoiners = allJoiners || joiners.length <= JOINERS_SHOWN + 1 ? joiners : joiners.slice(0, JOINERS_SHOWN);
  const price = BigInt(view.unitPrice);
  const isGoal = view.kind === "goal" && view.targetAmount !== null;
  const held = isGoal ? BigInt(view.heldAmount) : price * BigInt(view.joined);
  const { fee, payeeAmount } = held > 0n ? platformFee(held, settings.platformFeeBasisPoints) : { fee: 0n, payeeAmount: 0n };
  const deadline = new Date(view.deadline);
  const s = view.status;
  // Joins still being made: counted apart from the held ones (P2 #16), and those that wait for her to accept.
  const joining = joiners.filter((j) => j.status === "joining").length;
  const waitingOnYou = joiners.filter((j) => j.status === "joining" && j.waiting).length;

  /**
   * Runs one money action with the pocket. A failure says where the money is and the one thing to
   * do, never just "reload": `stuck` is what the person reads if the pocket couldn't finish.
   */
  async function withPocket(label: string, stuck: string, action: (p: NonNullable<Awaited<ReturnType<typeof getPocket>>>) => Promise<void>) {
    setError(null);
    let started = false;
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId) throw new PersonError("Open your pocket on this device first.");
      setStep(label);
      started = true;
      await action(pocket);
      setStep(null);
      router.refresh();
    } catch (e) {
      setStep(null);
      // Before the pocket opened (the passkey, the network) the reason is shown as is; after, where
      // the money stands and what to do.
      setError(started && !(e instanceof PersonError) ? stuck : friendlyError(e, "That didn't work. Try again."));
      if (started) router.refresh();
    }
  }

  const handleConfirm = () => withPocket("Charging everyone together… keep this page open until it finishes.",
    "That didn't finish. Anyone not charged yet is still only held. Open your pocket, leave it open for a minute, then come back here and press the button again.",
    async (p) => {
      const out = await confirmGroupOrder(p, view.id);
      const returned = out.filter((o) => o.outcome === "blame").length;
      const unfinished = out.filter((o) => o.outcome === "failed").length;
      const words: string[] = [];
      if (returned) words.push(`${returned} payment${returned === 1 ? "" : "s"} couldn't be taken and went back to the joiner.`);
      if (unfinished) words.push(`${unfinished} payment${unfinished === 1 ? " is" : "s are"} still held and not charged yet. Press Finish charging to take ${unfinished === 1 ? "it" : "them"}.`);
      if (words.length) setError(words.join(" "));
    });
  const handleClose = () => withPocket("Returning everyone's money…",
    "The order is closed and nobody will be charged, but some money hasn't gone back yet. Open your pocket and leave it open for a minute: it gives everything back.",
    async (p) => { await closeGroupOrder(p, view.id); });

  /** Only the words for joiners change after publishing; the terms people joined on stay fixed. */
  async function handleSaveDescription() {
    setSaving(true); setEditError(null);
    const r = await send(`/api/campaigns/${view.id}`, { method: "PATCH", json: { description }, fallback: "That didn't save. Try again." });
    setSaving(false);
    if (!r.ok) { setEditError(r.error); return; }
    setEditing(false);
    router.refresh();
  }

  return (
    <div className="phone">
      {s === "filled" || s === "complete" || s === "partial" ? (
        <header className="edit-scene" style={{ backgroundColor: s === "filled" ? "var(--sakura-light)" : "var(--matcha-light)", ...tileVar(s === "filled" ? "/art/boardcfilled-1.svg" : "/art/boardcfilleddone-1.svg") }}>
          <SceneImg art={s === "filled" ? "/art/boardcfilled-1.svg" : "/art/boardcfilleddone-1.svg"} />
          <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={DETAIL[0]} /></Link>
          {s === "filled" && <span lang="ja" aria-hidden="true" className="scene-tate" style={{ left: "auto", right: 26, top: 18, fontSize: 15 }}>{isGoal ? "たっせい" : "まんいん"}</span>}
        </header>
      ) : (
        <header className="edit-scene" style={{ backgroundColor: "var(--sakura-light)", ...tileVar("/art/boardcorderdetail-1.svg") }}>
          <SceneImg art="/art/boardcorderdetail-1.svg" />
          <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={DETAIL[0]} /></Link>
          <div className={`hanko scene-hanko${(STATUS[s] ?? "").length > 6 ? " long" : ""}`} aria-hidden="true"><span className="display">{STATUS[s]}</span></div>
          <div className="edit-title"><h1 className="display" style={{ overflowWrap: "anywhere" }}>{view.title}</h1><span lang="ja">{isGoal ? "目標 · みんなで応援" : "みんなで買う"}</span></div>
        </header>
      )}
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        {s === "filled" || s === "complete" || s === "partial" ? (
          <div className="status-head" {...(s === "complete" || s === "partial" ? { "data-testid": "order-done" } : {})}>
            <div>
              <h1 className="display" style={{ margin: 0, fontSize: 26, lineHeight: 1.2, overflowWrap: "anywhere" }}>{s === "filled" ? (isGoal ? "Goal reached!" : `${view.title} is full!`) : s === "complete" ? "Everyone's charged!" : "Charged, with some returned"}</h1>
              <span className="sub">{s === "filled" ? (isGoal ? `${people(view.joined)} · ${fmt(held)} held` : `${view.joined} of ${view.target} joined`) : `${view.title} · ${view.joined} paid together`}</span>
            </div>
            {s === "filled" && <div className="hanko inline" aria-hidden="true"><span className="display">{isGoal ? "Ready" : "Held"}</span></div>}
            <span className="sr-only" data-testid="order-status">{STATUS[s]}</span>
          </div>
        ) : <span className="sr-only" data-testid="order-status">{STATUS[s]}</span>}
        <div className="card" style={{ gap: 10 }}>
          {isGoal ? <AmountBar held={held} target={BigInt(view.targetAmount as string)} /> : <Thread joined={view.joined} target={view.target} />}
          <div className="kv"><strong><span data-testid="order-count">{isGoal ? `${formatCkb(held)} of ${fmt(BigInt(view.targetAmount as string))}` : `${view.joined} of ${view.target}`}</span>{joining > 0 && (s === "open" || s === "filled") && <span className="order-joining" data-testid="order-joining"> · {joining} joining</span>}</strong><span>{fmt(held)} {s === "complete" || s === "partial" ? "paid" : "held"}</span></div>
          {(s === "open" || s === "filled") && <p className="sub" style={{ margin: 0 }}>Closes <LocalTime iso={deadline.toISOString()} style="weekdayDateTime" />. {s === "filled" ? "Not confirmed by then? Everyone's money goes back to them." : isGoal ? "Goal not reached by then? Everyone's money goes back to them." : "Not full by then? Everyone's money goes back to them."}</p>}
        </div>
        {joining > 0 && (s === "open" || s === "filled") && (
          <div className="info-row yuzu" data-testid="order-joining-note"><p>
            {waitingOnYou > 0
              ? <>{waitingOnYou === 1 ? "1 person is" : `${waitingOnYou} people are`} waiting for you to accept: they paid while Tsunagu was closed. <Link href="/money/waiting">Accept now</Link> and {waitingOnYou === 1 ? "they count" : "they count"} toward the {isGoal ? "goal" : "order"}.</>
              : <>{joining === 1 ? "1 person is" : `${joining} people are`} joining right now. {joining === 1 ? "They count" : "They count"} once their money is held; if it doesn&apos;t go through, their place opens again by itself.</>}
          </p></div>
        )}
        {(s === "open" || s === "filled") && (
          <div className="order-tools">
            {/* While open, the big "Share to …" button below is the one way to share (creator audit P3-29); Edit then spans the row. */}
            {s === "filled" && <Link href={`/home/orders/${view.id}/share`} className="order-tool press" style={{ background: "var(--matcha-light)" }}><Svg svg={DETAIL[2]} />Share</Link>}
            <button type="button" className="order-tool press" onClick={() => { setDescription(view.description); setEditError(null); setEditing(true); }}><Svg svg={DETAIL[3]} />Edit</button>
          </div>
        )}
        {editing && (s === "open" || s === "filled") && (
          <div className="sheet-overlay" onClick={() => !saving && setEditing(false)}>
            <div className="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="edit-title" data-testid="edit-order" onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => { if (e.key === "Escape" && !saving) setEditing(false); }}>
              <span className="sheet-grip" aria-hidden="true" />
              <h2 id="edit-title" className="display">Edit {view.title}</h2>
              <label className="form-field"><span className="kv" style={{ paddingRight: 4 }}><span>A few words for {isGoal ? "supporters" : "joiners"}</span><span className="sub">{description.length} / 280</span></span>
                {/* The sheet opens on a person's tap, so moving focus into it is expected. */}
                <textarea rows={3} maxLength={280} value={description} autoFocus onChange={(e) => setDescription(e.target.value)} /></label>
              <div className="fixed-terms" data-testid="fixed-terms">
                <strong>Fixed once published</strong>
                <ul className="close-list">
                  <li><span className="dot-icon sakura"><Svg svg={CLOSE_ICONS.lock} /></span><span>{isGoal ? `Goal: ${fmt(BigInt(view.targetAmount as string))}, shares from ${fmt(price)}` : `${fmt(price)} each, ${view.target} people needed`}</span></li>
                  <li><span className="dot-icon sakura"><Svg svg={CLOSE_ICONS.lock} /></span><span>Closes <LocalTime iso={deadline.toISOString()} style="weekdayDateTime" /></span></li>
                  <li><span className="dot-icon sakura"><Svg svg={CLOSE_ICONS.lock} /></span><span>The name, {view.title}</span></li>
                </ul>
                <p className="sub" style={{ margin: 0 }}>Everyone {isGoal ? "supports" : "joins"} on the same terms, so these stay as they are. To change them, close this one early and start a new one.</p>
              </div>
              {editError && <div className="alert" role="alert">{editError}</div>}
              <button type="button" className="btn" disabled={saving || description.trim() === view.description.trim()} onClick={handleSaveDescription}>{saving ? "Saving…" : "Save"}</button>
              <button type="button" className="btn second" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        )}
        {s === "filled" && (
          <div className="card" style={{ gap: 8, background: "var(--yuzu-light)" }} data-testid="order-filled">
            <strong className="display" style={{ fontSize: 17 }}>{isGoal ? "Goal reached!" : "It's full!"} <span lang="ja">{isGoal ? "たっせい" : "まんいん"}</span></strong>
            <div className="kv"><span>{isGoal ? `Held from ${people(view.joined)}` : `Held, ${view.joined} × ${fmt(price)}`}</span><strong>{fmt(held)}</strong></div>
            <div className="kv"><span>Fee, {settings.platformFeeBasisPoints / 100}% of {isGoal ? "a reached goal" : "a filled order"}</span><strong>−{fmt(fee)}</strong></div>
            <hr className="rule" />
            <div className="kv"><strong>You get</strong><span className="display" style={{ fontSize: 18 }}>{fmt(payeeAmount)}</span></div>
            <span className="sub">Confirm by <LocalTime iso={deadline.toISOString()} style="weekdayDateTime" />, or everyone&apos;s money goes back to them. Everyone is charged together, in one go.</span>
          </div>
        )}
        {(s === "complete" || s === "partial") && (
          <div className="info-row matcha"><p>The money is in your pocket. Each joiner has a receipt.</p></div>
        )}
        {s === "refunded" && <div className="card" data-testid="order-refunded"><strong>Closed. Everyone&apos;s money went back to them.</strong><span className="sub">Nobody was charged and you paid no fee.</span></div>}
        {tools}
        {/* A group order lists its joiners once, in the organizer's tools above; a goal lists them here. */}
        {!tools && <section className="activity" aria-labelledby="joiners-title">
          <h2 id="joiners-title">{isGoal ? "Supporters" : "Joiners"}{s === "open" || s === "filled" ? " · money held, not sent" : ""}</h2>
          {joiners.length === 0 ? <p className="sub">No one yet. Share it to {isGoal ? "gather supporters" : "fill it"}.</p> : (
            <ul>{shownJoiners.map((j, i) => (
              <li key={`${j.at}${i}`}><span className="grow"><span className="row-title">{j.name}</span><span className="sub">{isGoal ? "supported" : "joined"} <LocalTime iso={j.at} style="date" />{j.blamed ? " · their payment didn't open, so it went back" : ""}</span></span>
                <span className="display act-amount">{fmt(j.amount === null ? price : BigInt(j.amount))}</span><span className="stamp">{paymentWord(j.status)}</span></li>
            ))}</ul>
          )}
          {shownJoiners.length < joiners.length && <button type="button" className="see-all" style={{ background: "none", border: 0, padding: 0, cursor: "pointer", font: "inherit", fontWeight: 900, textDecoration: "underline" }} onClick={() => setAllJoiners(true)}>See all {joiners.length} {isGoal ? "supporters" : "joiners"}</button>}
        </section>}
        {s === "open" && <div className="info-row yuzu"><p>When it {isGoal ? "reaches its goal" : "fills"}, you confirm with one tap and {isGoal ? "every supporter is" : view.target === 2 ? "both are" : `all ${view.target} are`} charged together.</p></div>}
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {error && <div className="alert" role="alert">{error}</div>}
        {s === "filled" && <button type="button" className="btn" disabled={Boolean(step)} onClick={handleConfirm}>Confirm and charge everyone</button>}
        {s === "filled" && <p className="hint" style={{ marginTop: -6 }}>You get {fmt(payeeAmount)} once everyone is charged.</p>}
        {s === "settling" && <button type="button" className="btn" disabled={Boolean(step)} onClick={handleConfirm}>Finish charging</button>}
        {s === "closing" && <button type="button" className="btn" disabled={Boolean(step)} onClick={handleClose}>Return everyone&apos;s money now</button>}
        {s === "open" && <Link href={`/home/orders/${view.id}/share`} className="btn" data-testid="order-share-cta"><Svg svg={DETAIL[2]} />Share to {isGoal ? "reach the goal" : "fill it"}</Link>}
        {confirmClose && (s === "open" || s === "filled") && (
          <div className="sheet-overlay" onClick={() => !step && setConfirmClose(false)}>
            <div className="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="close-title" data-testid="close-early" onClick={(e) => e.stopPropagation()}>
              <span className="sheet-grip" aria-hidden="true" />
              <h2 id="close-title" className="display">Close {view.title} early?</h2>
              <p className="sub" style={{ margin: 0 }}>{isGoal ? `It hasn't reached its goal: ${people(view.joined)} so far.` : `It hasn't filled yet: ${view.joined} of ${view.target} joined.`} Closing now means:</p>
              <ul className="close-list">
                <li><span className="dot-icon matcha"><Svg svg={CLOSE_ICONS.back} /></span><span>{view.joined === 0 ? "Nobody has joined yet, so there is nothing to give back." : isGoal ? `${view.joined === 1 ? "Your 1 supporter gets their" : `All ${view.joined} supporters get their`} share back, ${fmt(held)} in all.` : `${view.joined === 1 ? "Your 1 joiner gets" : `All ${view.joined} joiners get`} ${fmt(price)} back, ${fmt(held)} in all.`}</span></li>
                <li><span className="dot-icon yuzu"><Svg svg={CLOSE_ICONS.cash} /></span><span>Nobody is charged, and you pay no fee.</span></li>
                <li><span className="dot-icon fuji"><Svg svg={CLOSE_ICONS.link} /></span><span>The order link stops taking new joins.</span></li>
                <li><span className="dot-icon sakura"><Svg svg={CLOSE_ICONS.lock} /></span><span>It can&apos;t be reopened. You can start a new one any time.</span></li>
              </ul>
              {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
              <button type="button" className="btn" disabled={Boolean(step)} onClick={handleClose}><Svg svg={CLOSE_ICONS.back} />Close and return everyone&apos;s money</button>
              <button type="button" className="btn second" disabled={Boolean(step)} onClick={() => setConfirmClose(false)}>Keep it open</button>
            </div>
          </div>
        )}
        {(s === "complete" || s === "partial") && <Link href="/money" className="btn">Go to my money</Link>}
        <Link href={`/${view.handle}`} className="hint">See it on your page</Link>
        {(s === "open" || s === "filled") && !confirmClose && <button type="button" className="link-btn quiet-danger" disabled={Boolean(step)} onClick={() => setConfirmClose(true)}>Close early and return everyone&apos;s money</button>}
      </main>
    </div>
  );
}
