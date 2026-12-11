"use client";

import type { LastKnown } from "@/lib/pocket-snapshot";
import { LastKnownCard } from "../LastKnownCard";
import { tileVar } from "../../_ui/SceneArt";
import { CKB_EXCHANGES, FAUCET_PAGE, formatBalance, formatCkb, SHANNONS_PER_CKB } from "@tsunagu/core";
import { SetUpPocket } from "../../_ui/SetUpPocket";
import { NO_POCKET } from "@/lib/no-pocket";
import { LocalTime } from "../../_ui/LocalTime";
import "../../start/pocket/guide.css";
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
/** Something holding money in the pocket, which keeps a payment in progress (F-14). */
export type InFlight = { what: string; until: string | null };

/** Where the money comes from, said plainly for this network (ADR-175): Tsunagu takes no card yet. */
function WhereFrom({ network }: { network: "dev" | "testnet" | "mainnet" }) {
  return (
    <section className="card" data-testid="add-where-from" aria-labelledby="add-where-title">
      <h2 id="add-where-title" className="label">Where the money comes from</h2>
      {network === "dev" && <p className="lead" style={{ margin: 0 }}>On this test network Tsunagu&apos;s test wallet adds it for you, free. Nothing to buy.</p>}
      {network === "testnet" && (
        <p className="lead" style={{ margin: 0 }}>This is the test network, so CKB is free: get some from the <a href={FAUCET_PAGE} target="_blank" rel="noopener noreferrer">CKB test faucet</a> into your wallet, then add it here.</p>
      )}
      {network === "mainnet" && (
        <>
          <p className="lead" style={{ margin: 0 }}>Tsunagu can&apos;t take a card yet. Buy a little CKB on an exchange, send it to your CKB wallet, then add it here:</p>
          <ul className="guide-exchanges">
            {CKB_EXCHANGES.map((e) => <li key={e.name}><a href={e.url} target="_blank" rel="noopener noreferrer"><strong>{e.name}</strong></a><span className="sub">Pay with: {e.payWith}</span></li>)}
          </ul>
        </>
      )}
      <p className="sub" style={{ margin: 0 }}>Only paying one creator? Where they take Lightning, you can pay from any Bitcoin Lightning wallet without adding money here: look for <strong>Pay with Lightning</strong> on their page.</p>
    </section>
  );
}

export function AddMoney({ settings, rpId, lastKnown = null, network = "dev", inFlight = [] }: { settings: PocketSettings; rpId: string; lastKnown?: LastKnown | null;
  network?: "dev" | "testnet" | "mainnet";
  /** Holds and waiting payments in this pocket, read by the server, to say what keeps it busy. */
  inFlight?: InFlight[] }) {
  const [view, setView] = useState<View>({ kind: "locked" });
  const [extra, setExtra] = useState(CHOICES[1] as bigint);
  const [pocket, setPocket] = useState<Pocket | null>(null);
  const walletFunding = useWalletFunding(settings);

  async function handleCheck() {
    try {
      setView({ kind: "working", step: "Unlocking your pocket…" });
      const p = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!p?.channelId || (await p.isClosed())) {
        setView({ kind: "error", message: NO_POCKET });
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
          <p className="sub" style={{ margin: 0 }}>From a CKB wallet of your own. Your pocket is rebuilt bigger, and what&apos;s in it now comes along.</p>
        </div>
        {view.kind === "locked" && (
          <LastKnownCard lastKnown={lastKnown} line="Open your pocket to choose how much to add. Your wallet asks before anything moves." />
        )}
        {(view.kind === "locked" || view.kind === "ready" || view.kind === "blocked") && <WhereFrom network={network} />}
        {(view.kind === "ready" || view.kind === "blocked") && (
          <>
            {view.kind === "blocked" && (
              <div className="note-row wait" data-testid="add-blocked">
                <div>
                  <p style={{ margin: 0 }}>Money in your pocket is still in progress, so adding more waits until it settles.{inFlight.length > 0 ? " What's in progress:" : ""}</p>
                  {inFlight.length > 0 && (
                    <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                      {inFlight.map((f, i) => <li key={i}>{f.what}{f.until ? <>: settles by <LocalTime iso={f.until} /> at the latest</> : null}</li>)}
                    </ul>
                  )}
                  <p style={{ margin: "6px 0 0" }}>Until then you can still pay from the {formatBalance(view.current, "ckb")} you have.</p>
                </div>
              </div>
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
              <div className="kv"><span>In your pocket now</span><strong data-testid="add-current">{formatBalance(view.current, "ckb")}</strong></div>
              <div className="kv"><span>You add</span><strong>{formatCkb(extra)} CKB</strong></div>
              <hr className="rule" />
              <div className="kv"><span>Your new pocket</span><span className="display" data-testid="add-total">{formatBalance(view.current + extra, "ckb")}</span></div>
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
        {view.kind === "error" && (view.message === NO_POCKET ? <SetUpPocket back="/pocket/add" label="Set up my pocket" /> : <div className="alert" role="alert">{view.message}</div>)}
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
