"use client";

import { formatAmount, formatCkb } from "@tsunagu/core";
import type { RecoveryPocket, RecoveryProgress } from "@tsunagu/pocket";
import { useEffect, useRef, useState } from "react";
import { friendlyError, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { beginRecovery, safetyWait } from "@/lib/recovery-client";

type View =
  | { kind: "intro" }
  | { kind: "confirm" }
  | { kind: "working"; step: string }
  | { kind: "waiting"; received: bigint; balance: bigint; closedAt: number; held: bigint; heldUntil: number; rusd: Rusd | null }
  | { kind: "done"; received: bigint; rusd: Rusd | null; reserve: bigint };

/** The RUSD part of a recovery: what the old pocket held, and what it had sent into holds. */
type Rusd = { balance: bigint; held: bigint };

function rusdOf(r: RecoveryProgress): Rusd | null {
  const token = r.channels.find((c) => c.asset);
  return token ? { balance: token.balance, held: token.held } : null;
}

const STEP_MS = 10_000;

/**
 * Once every channel's money has arrived, a pocket that held RUSD still has its CKB fee reserve
 * (set aside to pay a force-close's fees). It belongs to the person, so it goes back to the same
 * wallet. Returns what was sent (0 when there was none, or it had already gone). If sending fails,
 * this throws and the page stays on "on its way", so the next round tries again.
 */
async function returnReserve(p: RecoveryPocket): Promise<bigint> {
  if ((await p.feeReserve()) === 0n) return 0n;
  return (await p.returnReserve())?.amount ?? 0n;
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

  // While recovering, answer the watchtower and watch the wallet every few seconds.
  useEffect(() => {
    if (view.kind !== "waiting") return;
    let stopped = false;
    const tick = async () => {
      const p = pocketRef.current;
      if (!p || stopped) return;
      try {
        const r = await p.step();
        if (stopped) return;
        if (r.done) {
          setView({ kind: "done", received: r.received, rusd: rusdOf(r), reserve: await returnReserve(p) });
          return;
        }
        setView({ kind: "waiting", received: r.received, balance: r.balance, closedAt: p.closedAt, held: r.held, heldUntil: r.heldUntil, rusd: rusdOf(r) });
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
      setView(first.done ? { kind: "done", received: first.received, rusd: rusdOf(first), reserve: await returnReserve(p) } : { kind: "waiting", received: first.received, balance: first.balance, closedAt: p.closedAt, held: first.held, heldUntil: first.heldUntil, rusd: rusdOf(first) });
    } catch (e) {
      setError(friendlyError(e, "Recovery didn't start. Nothing changed; please try again."));
      setView({ kind: resume ? "intro" : "confirm" });
    }
  }

  if (view.kind === "done") {
    return (
      <div className="card" data-testid="recover-done">
        <span className="label">Your money is back</span>
        <p className="lead">{formatCkb(view.received)} CKB{view.rusd !== null ? ` and ${formatAmount(view.rusd.balance, "rusd")}` : ""} from your old pocket arrived in your wallet.</p>
        {view.reserve > 0n && <p className="sub" data-testid="recover-reserve" style={{ margin: 0 }}>The {formatCkb(view.reserve)} CKB it kept aside for network fees is on its way to the same wallet.</p>}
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
    const when = <time dateTime={readyAt.toISOString()}>{readyAt.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>;
    return (
      <div className="card" data-testid="recover-waiting" style={{ gap: 10 }}>
        <span className="label">Your old pocket&apos;s money is on its way back</span>
        {view.held > 0n ? (
          <p className="lead" data-testid="recover-held">
            Your old pocket is closed. It still had {formatCkb(view.held)} CKB held in a group order or request, so the network releases everything together once that
            hold runs out: its {formatCkb(view.balance)} CKB, plus the {formatCkb(view.held)} CKB unless the order filled and paid it out. That is around {when}.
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
        <p className="sub" style={{ margin: 0 }}>Keep this page open, or come back after then and tap Continue: your key signs the last step. Arrived so far: {formatCkb(view.received)} CKB.</p>
        {error && <div className="alert" role="alert">{error}</div>}
        {onNewPocket && <button type="button" className="btn second" onClick={onNewPocket}>Start a new pocket now</button>}
      </div>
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
        <button type="button" className="btn" onClick={() => void handleRecover()}>{resume ? "Continue" : "Close it and bring my money back"}</button>
      ) : (
        <button type="button" className="btn" onClick={() => setView({ kind: "confirm" })}>I lost that phone</button>
      ))}
    </div>
  );
}
