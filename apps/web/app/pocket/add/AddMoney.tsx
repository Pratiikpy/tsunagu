"use client";

import type { LastKnown } from "@/lib/pocket-snapshot";
import { LastKnownCard } from "../LastKnownCard";
import { tileVar } from "../../_ui/SceneArt";
import { formatCkb, SHANNONS_PER_CKB } from "@tsunagu/core";
import { TakeOutBlocked, type Pocket } from "@tsunagu/pocket";
import Link from "next/link";
import { useState } from "react";
import { friendlyError, getPocket, openFunded, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { useWalletFunding, WalletPanel } from "../../_ui/WalletFunding";
import { ICONS as POCKET } from "../../_boards/F_Pocket";
import { Svg } from "../../_ui/Svg";
import { PersonError } from "@/lib/person-error";

const CHOICES = [100n, 200n, 500n].map((c) => c * SHANNONS_PER_CKB);
/** Used only for pockets opened before their funding amount was recorded (observed reserve). */
const FALLBACK_RESERVE = 100n * SHANNONS_PER_CKB;

type View =
  | { kind: "locked" }
  | { kind: "working"; step: string }
  | { kind: "ready"; current: bigint; reserve: bigint }
  | { kind: "blocked"; current: bigint }
  | { kind: "done"; total: bigint }
  | { kind: "error"; message: string };

/**
 * Add money (ADR-16): the pocket moves to a bigger one. Its channel closes, returning the balance
 * to the wallet it came from, and a new channel opens for the old balance plus what is added.
 */
export function AddMoney({ settings, rpId, lastKnown = null }: { settings: PocketSettings; rpId: string; lastKnown?: LastKnown | null }) {
  const [view, setView] = useState<View>({ kind: "locked" });
  const [extra, setExtra] = useState(CHOICES[1] as bigint);
  const [pocket, setPocket] = useState<Pocket | null>(null);
  const walletFunding = useWalletFunding(settings);

  async function handleCheck() {
    try {
      setView({ kind: "working", step: "Unlocking your pocket…" });
      const p = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!p?.channelId || (await p.isClosed())) {
        setView({ kind: "error", message: "There is no open pocket yet. Set one up from your pocket screen." });
        return;
      }
      const current = (await p.balance())?.spendable ?? 0n;
      setPocket(p);
      if (await p.paymentsMoving()) { setView({ kind: "blocked", current }); return; }
      // The new channel keeps the same reserve aside (same shutdown script), so fund it on top.
      const reserve = (await p.reserve()) ?? FALLBACK_RESERVE;
      setView({ kind: "ready", current, reserve });
    } catch (e) {
      setView({ kind: "error", message: friendlyError(e) });
    }
  }

  async function handleAdd() {
    if (!pocket || view.kind !== "ready") return;
    const total = view.current + extra;
    const amount = total + view.reserve;
    const onStep = (step: string) => setView({ kind: "working", step });
    try {
      // Off the dev chain the new pocket is filled from the person's wallet (connected first).
      const wallet = settings.devChain ? undefined : await walletFunding.source();
      if (!settings.devChain && !wallet) throw new PersonError("Connect your CKB wallet first. The new pocket is filled from it.");
      onStep("Moving your money out of the old pocket…");
      await pocket.takeOut();
      await openFunded(pocket, settings, amount, onStep, wallet);
      setView({ kind: "done", total: (await pocket.balance())?.spendable ?? total });
    } catch (e) {
      if (e instanceof TakeOutBlocked) { await handleCheck(); return; }
      setView({ kind: "error", message: friendlyError(e) });
    }
  }

  return (
    <div className="phone pocket-page">
      <header className="pocket-scene short" style={tileVar("/art/boardv3addmoney-1.svg")}>
        <img src="/art/boardv3addmoney-1.svg" alt="" />
        <img src="/art/boardv3addmoney-2.svg" alt="" />
        <Link href="/pocket" aria-label="Back to your pocket" className="round-btn press top-left"><Svg svg={POCKET[0]} /></Link>
        <span lang="ja" aria-hidden="true" className="tate-tag display">入金</span>
      </header>
      <main className="pocket-body">
        <div>
          <h1 className="display" style={{ margin: 0, fontSize: 22 }}>Add money</h1>
          <p className="sub" style={{ margin: 0 }}>Your pocket moves to a bigger one, with everything already in it.</p>
        </div>
        {view.kind === "locked" && (
          <LastKnownCard lastKnown={lastKnown} line="Open your pocket to choose how much to add. Your wallet asks before anything moves." />
        )}
        {(view.kind === "ready" || view.kind === "blocked") && (
          <>
            {view.kind === "blocked" && (
              <div className="note-row wait" data-testid="add-blocked"><p>A payment is still on its way through your pocket. Adding money opens once it finishes.</p></div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span id="add-label" style={{ fontSize: 13, fontWeight: 900, paddingLeft: 4 }}>How much to add</span>
              <div role="group" aria-labelledby="add-label" className="amount-grid three">
                {CHOICES.map((c) => (
                  <button key={c.toString()} type="button" aria-pressed={c === extra} className="amount press" onClick={() => setExtra(c)}>{formatCkb(c)} CKB</button>
                ))}
              </div>
            </div>
            <div className="card">
              <div className="kv"><span>In your pocket now</span><strong data-testid="add-current">{formatCkb(view.current)} CKB</strong></div>
              <div className="kv"><span>You add</span><strong>{formatCkb(extra)} CKB</strong></div>
              <hr className="rule" />
              <div className="kv"><span>Your new pocket</span><span className="display" data-testid="add-total">{formatCkb(view.current + extra)} CKB</span></div>
            </div>
            {!settings.devChain && <WalletPanel funding={walletFunding} settings={settings} amount={extra} />}
            <div className="note-row dashed"><p><strong>One approval from your wallet.</strong> Your current money passes through your wallet for a few minutes, which costs two tiny network fees.</p></div>
          </>
        )}
        {view.kind === "done" && (
          <div className="card" data-testid="add-done">
            <span className="pill ok" style={{ alignSelf: "flex-start" }}>Ready</span>
            <p className="lead">Your pocket now holds {formatCkb(view.total)} CKB, ready to spend.</p>
          </div>
        )}
        {view.kind === "working" && walletFunding.approval && <WalletPanel funding={walletFunding} settings={settings} amount={extra} />}
        {view.kind === "working" && <p className="lead" role="status" aria-live="polite">{view.step}</p>}
        {view.kind === "error" && <div className="alert" role="alert">{view.message}</div>}
        <div style={{ flexGrow: 1 }} />
        {view.kind === "locked" || view.kind === "error" ? (
          <button type="button" className="btn" onClick={handleCheck}>Check my pocket</button>
        ) : view.kind === "ready" ? (
          <button type="button" className="btn long" onClick={handleAdd} disabled={!settings.devChain && !walletFunding.wallet}>Add {formatCkb(extra)} CKB</button>
        ) : view.kind === "blocked" ? (
          <button type="button" className="btn second" onClick={handleCheck}>Check again</button>
        ) : view.kind === "done" ? (
          <Link href="/pocket" className="btn second">Back to my pocket</Link>
        ) : null}
      </main>
    </div>
  );
}
