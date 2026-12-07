"use client";

import { formatCkb } from "@tsunagu/core";
import { TakeOutBlocked, type Pocket } from "@tsunagu/pocket";
import Link from "next/link";
import { useState } from "react";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { ICONS as OUT } from "../../_boards/F_PocketOutReady";
import { Svg } from "../../_ui/Svg";
import { friendlyError } from "@/lib/person-error";

type View =
  | { kind: "locked" }
  | { kind: "working"; step: string }
  | { kind: "ready"; amount: bigint; destination: string }
  | { kind: "blocked"; amount: bigint; destination: string }
  | { kind: "done"; amount: bigint; fee: bigint }
  | { kind: "error"; message: string };

function shortScript(s: { args: string } | null): string {
  if (!s) return "unknown";
  return s.args.length > 14 ? `${s.args.slice(0, 8)}…${s.args.slice(-4)}` : s.args;
}

/** Take everything out (design board F_PocketOutReady / F_PocketOut). */
export function TakeOut({ settings, rpId, role = "main" }: { settings: PocketSettings; rpId: string; role?: "main" | "helper" }) {
  const [view, setView] = useState<View>({ kind: "locked" });
  const [pocket, setPocket] = useState<Pocket | null>(null);

  async function handleCheck() {
    try {
      setView({ kind: "working", step: "Unlocking your pocket…" });
      const p = await getPocket(settings, await unlockKitKey(rpId), false, role);
      if (!p?.channelId || (await p.isClosed())) {
        setView({ kind: "error", message: "There is no open pocket to take money out of." });
        return;
      }
      const ch = await p.channel();
      const b = await p.balance();
      const destination = shortScript(await p.exitScript());
      setPocket(p);
      const amount = b?.spendable ?? 0n;
      setView(ch?.pending_tlcs?.length ? { kind: "blocked", amount, destination } : { kind: "ready", amount, destination });
    } catch (e) {
      setView({ kind: "error", message: friendlyError(e, "Something went wrong") });
    }
  }

  async function handleTakeOut() {
    if (!pocket || view.kind !== "ready") return;
    const amount = view.amount;
    try {
      setView({ kind: "working", step: "Closing your pocket with the hub…" });
      const { closeFee } = await pocket.takeOut();
      setView({ kind: "done", amount, fee: closeFee });
    } catch (e) {
      if (e instanceof TakeOutBlocked) { await handleCheck(); return; }
      setView({ kind: "error", message: friendlyError(e, "Something went wrong") });
    }
  }

  return (
    <div className="phone pocket-page" style={{ background: "var(--matcha-light)" }}>
      <header className="pocket-scene short">
        <img src="/art/boardfpocketoutready-1.svg" alt="" />
        <img src="/art/boardfpocketoutready-2.svg" alt="" />
        <Link href="/pocket" aria-label="Back to your pocket" className="round-btn press top-left"><Svg svg={OUT[0]} /></Link>
        <span lang="ja" aria-hidden="true" className="tate-tag display">出金</span>
      </header>
      <main className="pocket-body">
        <div>
          <h1 className="display" style={{ margin: 0, fontSize: 22 }}>Take everything out</h1>
          <p className="sub" style={{ margin: 0 }}>The whole pocket comes out at once.</p>
        </div>
        {(view.kind === "ready" || view.kind === "blocked") && (
          <>
            {view.kind === "ready" ? (
              <div className="note-row ok"><Svg svg={OUT[1]} /><p>Nothing is moving right now, so you can take everything out.</p></div>
            ) : (
              <div className="note-row wait" data-testid="takeout-blocked"><Svg svg={OUT[1]} /><p>A payment is still on its way through your pocket. Taking money out opens once it finishes.</p></div>
            )}
            <div className="card">
              <div className="kv"><span>Ready in your pocket</span><span className="display" data-testid="takeout-amount">{formatCkb(view.amount)} CKB</span></div>
              <hr className="rule" />
              <div className="kv"><span>Goes to</span><strong>The wallet you added money from ({view.destination})</strong></div>
              <div className="kv"><span>When</span><strong>A few minutes · small network fee</strong></div>
            </div>
            <div className="note-row dashed"><Svg svg={OUT[4]} /><p><strong>This closes your pocket.</strong> To pay or receive again later, you set up a new one.</p></div>
          </>
        )}
        {view.kind === "done" && (
          <div className="card" data-testid="takeout-done">
            <span className="pill ok" style={{ alignSelf: "flex-start" }}>On its way</span>
            <p className="lead">{formatCkb(view.amount)} CKB is leaving your pocket for your wallet, less a network fee of {formatCkb(view.fee)} CKB. Your pocket is now closed.</p>
          </div>
        )}
        {view.kind === "working" && <p className="lead" role="status" aria-live="polite">{view.step}</p>}
        {view.kind === "error" && <div className="alert" role="alert">{view.message}</div>}
        <div style={{ flexGrow: 1 }} />
        {view.kind === "locked" || view.kind === "error" ? (
          <button type="button" className="btn" onClick={handleCheck}>Check my pocket</button>
        ) : view.kind === "ready" ? (
          <button type="button" className="btn long" onClick={handleTakeOut}><Svg svg={OUT[8]} />Take out {formatCkb(view.amount)} CKB and close my pocket</button>
        ) : view.kind === "blocked" ? (
          <button type="button" className="btn second" onClick={handleCheck}>Check again</button>
        ) : view.kind === "done" ? (
          <Link href="/pocket" className="btn second">Back to my pocket</Link>
        ) : null}
      </main>
    </div>
  );
}
