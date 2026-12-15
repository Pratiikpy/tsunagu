"use client";

import { formatAmount, formatBalance, formatCkb, reserveTopUp } from "@tsunagu/core";
import type { RecoveryPocket, RecoveryProgress } from "@tsunagu/pocket";
import { useEffect, useRef, useState } from "react";
import { friendlyError, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { beginRecovery, safetyWait } from "@/lib/recovery-client";
import { useWalletFunding, WalletPanel } from "../_ui/WalletFunding";

type View =
  | { kind: "intro" }
  | { kind: "confirm" }
  | { kind: "working"; step: string }
  | { kind: "waiting"; received: bigint; balance: bigint; closedAt: number; held: bigint; heldUntil: number; rusd: Rusd | null; needsFee: string | null }
  | { kind: "done"; received: bigint; balance: bigint; rusd: Rusd | null; reserve: bigint; short: boolean };

/** The RUSD part of a recovery: what the old pocket held, what it had sent into holds, and what arrived. */
type Rusd = { balance: bigint; held: bigint; received: bigint };

function rusdOf(r: RecoveryProgress): Rusd | null {
  const token = r.channels.find((c) => c.asset);
  return token ? { balance: token.balance, held: token.held, received: token.received } : null;
}

/** The step the pocket could not pay the network fee for, if any (the pocket's own reason). */
function needsFeeOf(r: RecoveryProgress): string | null {
  return r.channels.find((c) => c.needsFeeReserve)?.needsFeeReserve ?? null;
}

function waitingView(r: RecoveryProgress, p: RecoveryPocket): View {
  return { kind: "waiting", received: r.received, balance: r.balance, closedAt: p.closedAt, held: r.held, heldUntil: r.heldUntil, rusd: rusdOf(r), needsFee: needsFeeOf(r) };
}

const STEP_MS = 10_000;
/** After topping up, how long before offering to add more if a step still can't pay its fee. */
const TOP_UP_SETTLE_MS = 10 * 60_000;

/**
 * Once every channel's money has arrived, what is left in the old pocket's CKB fee reserve (set
 * aside for a force-close's fees, or put there by the person to pay for a step) belongs to the
 * person, so it goes back to the same wallet. Returns what was sent (0 when there was none, or it
 * had already gone). If sending fails, this throws and the page stays on "on its way", so the next
 * round tries again.
 */
async function returnReserve(p: RecoveryPocket): Promise<bigint> {
  if ((await p.feeReserve()) === 0n) return 0n;
  return (await p.returnReserve())?.amount ?? 0n;
}

async function doneView(r: RecoveryProgress, p: RecoveryPocket): Promise<View> {
  return { kind: "done", received: r.received, balance: r.balance, rusd: rusdOf(r), reserve: await returnReserve(p), short: r.channels.some((c) => c.short) };
}

/**
 * A step of the old pocket's settlement can't pay its own network fee: claiming a payment that came
 * back after its hold ran out needs a second input, and a payout smaller than a cell needs topping up
 * (packages/pocket rust settle.rs `fund`). The person puts plain CKB in the old pocket's fee reserve
 * from their own wallet; the next round signs the step, and what isn't used comes back with the rest.
 */
function FeeTopUp({ settings, pocket, reason }: { settings: PocketSettings; pocket: RecoveryPocket; reason: string }) {
  const funding = useWalletFunding(settings);
  const [sent, setSent] = useState<{ at: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const amount = reserveTopUp(reason);
  const lock = pocket.feeReserveLock();

  async function topUp() {
    setProblem(null);
    setSending(true);
    try {
      const source = await funding.source();
      if (!source?.payTo || !lock) throw new Error("This wallet can't send to the fee reserve.");
      await source.payTo(lock, amount);
      setSent({ at: Date.now() });
    } catch (e) {
      setProblem(friendlyError(e, "Nothing left your wallet. Try again."));
    } finally {
      setSending(false);
    }
  }

  const waitingForIt = sent !== null && Date.now() - sent.at < TOP_UP_SETTLE_MS;
  return (
    <div className="card" data-testid="recover-needs-fee" style={{ gap: 10 }}>
      <span className="label">One step needs a small network fee</span>
      <p className="lead" style={{ margin: 0 }}>
        Part of your old pocket&apos;s money (a payment that came back from an order or request, or a payout too small to stand alone) can only be claimed with a
        little CKB beside it to pay the network fee. Put {formatCkb(amount)} CKB aside for it from your wallet: what isn&apos;t used comes back to the same wallet
        with the rest of your money.
      </p>
      {!lock ? (
        <div className="alert" role="alert">This version of the app can&apos;t top up the fee reserve. Your money is safe on chain; update the app and come back.</div>
      ) : waitingForIt ? (
        <p className="sub" role="status" data-testid="recover-fee-sent" style={{ margin: 0 }}>Sent from your wallet. Once the network confirms it (a minute or two), your key signs the step. Keep this page open.</p>
      ) : (
        <>
          <WalletPanel funding={funding} settings={settings} amount={amount} />
          {funding.wallet && !funding.approval && (
            <button type="button" className="btn" disabled={sending} onClick={() => void topUp()}>
              {sending ? "Sending…" : sent ? `Still not enough: put ${formatCkb(amount)} CKB more aside` : `Put ${formatCkb(amount)} CKB aside`}
            </button>
          )}
        </>
      )}
      {problem && <div className="alert" role="alert">{problem}</div>}
    </div>
  );
}

/**
 * Lost phone (ADR-14): this device has no pocket, but the account has one. Either the person still
 * has that phone (use it there), or they bring its money back to their own wallet from here.
 * `resume` continues a recovery already started (after a reload, or hours later).
 */
export function RecoverPocket({ settings, rpId, resume, onNewPocket }: { settings: PocketSettings; rpId: string; resume: boolean; onNewPocket?: () => void }) {
  const [view, setView] = useState<View>({ kind: "intro" });
  const [error, setError] = useState<string | null>(null);
  const pocketRef = useRef<RecoveryPocket | null>(null);

  // While recovering, answer the watchtower and ask where the settlement stands every few seconds.
  useEffect(() => {
    if (view.kind !== "waiting") return;
    let stopped = false;
    const tick = async () => {
      const p = pocketRef.current;
      if (!p || stopped) return;
      try {
        const r = await p.step();
        if (stopped) return;
        setError(null);
        setView(r.done ? await doneView(r, p) : waitingView(r, p));
      } catch (e) {
        if (!stopped) setError(friendlyError(e, "The network didn't answer this time. It keeps trying while this page is open."));
      }
    };
    const t = setInterval(() => { void tick(); }, STEP_MS);
    return () => { stopped = true; clearInterval(t); };
  }, [view.kind]);

  async function handleRecover() {
    setError(null);
    try {
      setView({ kind: "working", step: "Opening your backup with your key…" });
      const kitKey = await unlockKitKey(rpId);
      setView({ kind: "working", step: resume ? "Reconnecting to your old pocket…" : "Closing your old pocket on the network…" });
      const p = await beginRecovery(settings, kitKey);
      pocketRef.current = p;
      const first = await p.step();
      setView(first.done ? await doneView(first, p) : waitingView(first, p));
    } catch (e) {
      setError(friendlyError(e, "Recovery didn't start. Nothing changed; please try again."));
      setView({ kind: resume ? "intro" : "confirm" });
    }
  }

  if (view.kind === "done") {
    return (
      <div className="card" data-testid="recover-done" data-short={view.short}>
        <span className="label">{view.short ? "Your old pocket is closed" : "Your money is back"}</span>
        <p className="lead">{formatBalance(view.received, "ckb")}{view.rusd !== null ? ` and ${formatAmount(view.rusd.received, "rusd")}` : ""} from your old pocket arrived in your wallet.</p>
        {view.short && (
          <p className="sub" role="status" data-testid="recover-short" style={{ margin: 0 }}>
            That is less than the {formatBalance(view.balance, "ckb")}{view.rusd !== null ? ` and ${formatAmount(view.rusd.balance, "rusd")}` : ""} it held: the network paid the rest
            elsewhere when it closed. Nothing more can come from it, so keep this page and its date if you want to ask us about it.
          </p>
        )}
        {view.reserve > 0n && <p className="sub" data-testid="recover-reserve" style={{ margin: 0 }}>The {formatBalance(view.reserve, "ckb")} it kept aside for network fees is on its way to the same wallet.</p>}
        {onNewPocket && <button type="button" className="btn" onClick={onNewPocket}>Set up a new pocket here</button>}
      </div>
    );
  }
  if (view.kind === "waiting") {
    // With a payment still held, Fiber releases the pocket's balance only once every pending payment
    // has run out or been paid (fiber-lib watchtower), so everything comes back together then.
    const safeAt = view.closedAt + (settings.network === "dev" ? 5 * 60_000 : 4 * 3_600_000);
    const held = view.held > 0n || (view.rusd?.held ?? 0n) > 0n;
    const readyAt = new Date(held ? Math.max(safeAt, view.heldUntil) : safeAt);
    const when = <time dateTime={readyAt.toISOString()}>{readyAt.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>;
    return (
      <>
        <div className="card" data-testid="recover-waiting" style={{ gap: 10 }}>
          <span className="label">Your old pocket&apos;s money is on its way back</span>
          {view.held > 0n ? (
            <p className="lead" data-testid="recover-held">
              Your old pocket is closed. It still had {formatBalance(view.held, "ckb")} held in a group order or request, so the network releases everything together once that
              hold runs out: its {formatBalance(view.balance, "ckb")}, plus the {formatBalance(view.held, "ckb")} unless the order filled and paid it out. That is around {when}.
            </p>
          ) : (
            <p className="lead">
              Your old pocket is closed. Its {formatCkb(view.balance)} CKB goes to the wallet you filled it from after the network&apos;s safety wait ({safetyWait(settings)}), from about {when}.
            </p>
          )}
          {view.rusd !== null && view.rusd.held > 0n && (
            <p className="lead" data-testid="recover-rusd-held" style={{ margin: 0 }}>
              It also had {formatAmount(view.rusd.held, "rusd")} held in a group order or request: that comes back with the rest around {when}, unless the order filled and paid it out.
            </p>
          )}
          {view.rusd !== null && view.rusd.balance > 0n && <p className="lead" data-testid="recover-rusd" style={{ margin: 0 }}>Its {formatAmount(view.rusd.balance, "rusd")} comes back to the same wallet at the same time.</p>}
          <p className="sub" style={{ margin: 0 }}>
            Keep this page open, or come back after then and tap Continue: your key signs each step until the network has paid out everything, including the CKB the
            pocket kept aside. Arrived so far: {formatCkb(view.received)} CKB.
          </p>
          {error && <div className="alert" role="alert">{error}</div>}
          {onNewPocket && <button type="button" className="btn second" onClick={onNewPocket}>Start a new pocket now</button>}
        </div>
        {view.needsFee && pocketRef.current && <FeeTopUp settings={settings} pocket={pocketRef.current} reason={view.needsFee} />}
      </>
    );
  }
  return (
    <div className="card" data-testid="recover-pocket" style={{ gap: 10 }}>
      {resume ? (
        <>
          <span className="label">Bring back your old pocket&apos;s money</span>
          <p className="lead">You started bringing your old pocket&apos;s money back to your wallet. Continue so your key can sign the last step.</p>
        </>
      ) : view.kind === "confirm" ? (
        <>
          <span className="label">Bring your money back</span>
          <p className="lead">
            Your old pocket will be closed for good. Everything in it goes to the wallet you filled it from, after the network&apos;s safety wait ({safetyWait(settings)}).
            Payments that were still waiting go back to whoever sent them.
          </p>
          <p className="sub" style={{ margin: 0 }}>Only your key can do this: your backup opens with the same passkey you sign in with, and it can only send the money to your own wallet.</p>
        </>
      ) : (
        <>
          <span className="label">Your pocket is on another phone</span>
          <p className="lead">This phone doesn&apos;t hold your pocket. If you still have the other phone, open Tsunagu there to use it or take your money out.</p>
          <p className="sub" style={{ margin: 0 }}>Lost it, or it stopped working? Your backup can bring the money back to your wallet from here.</p>
        </>
      )}
      {view.kind === "working" && <p className="lead" role="status" aria-live="polite">{view.step}</p>}
      {error && <div className="alert" role="alert">{error}</div>}
      {view.kind !== "working" && (resume || view.kind === "confirm" ? (
        <button type="button" className="btn long" onClick={() => void handleRecover()}>{resume ? "Continue" : "Close it and bring my money back"}</button>
      ) : (
        <button type="button" className="btn" onClick={() => setView({ kind: "confirm" })}>I lost that phone</button>
      ))}
    </div>
  );
}
