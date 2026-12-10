"use client";

import type { LastKnown } from "@/lib/pocket-snapshot";
import { LastKnownCard } from "../LastKnownCard";
import { tileVar } from "../../_ui/SceneArt";
import { formatAmount, formatCkb, type AssetId } from "@tsunagu/core";
import { TakeOutBlocked, type Pocket, type PocketAsset } from "@tsunagu/pocket";
import Link from "next/link";
import { useState } from "react";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { ICONS as OUT } from "../../_boards/F_PocketOutReady";
import { Svg } from "../../_ui/Svg";
import { friendlyError } from "@/lib/person-error";

/** A token pocket still open beside the CKB one (RUSD, wBTC), with what it holds. */
interface OpenToken { asset: PocketAsset; id: AssetId; amount: bigint }

type View =
  | { kind: "locked" }
  | { kind: "working"; step: string }
  | { kind: "ready"; amount: bigint | null; tokens: OpenToken[]; destination: string }
  | { kind: "blocked"; amount: bigint | null; tokens: OpenToken[]; destination: string }
  | { kind: "done"; amount: bigint | null; fee: bigint; tokens: OpenToken[]; reserveBack: bigint | null }
  | { kind: "error"; message: string };

/** The asset id a token pocket's channel is in, by the name it was opened under. */
const tokenId = (asset: PocketAsset): AssetId => (asset.name === "wBTC" ? "wbtc" : "rusd");

function shortScript(s: { args: string } | null): string {
  if (!s) return "unknown";
  return s.args.length > 14 ? `${s.args.slice(0, 8)}…${s.args.slice(-4)}` : s.args;
}

/** Take everything out (design board F_PocketOutReady / F_PocketOut). */
export function TakeOut({ settings, rpId, role = "main", lastKnown = null }: { settings: PocketSettings; rpId: string; role?: "main" | "helper"; lastKnown?: LastKnown | null }) {
  const [view, setView] = useState<View>({ kind: "locked" });
  const [pocket, setPocket] = useState<Pocket | null>(null);

  async function handleCheck() {
    try {
      setView({ kind: "working", step: "Unlocking your pocket…" });
      const p = await getPocket(settings, await unlockKitKey(rpId), false, role);
      if (!p?.channelId) {
        setView({ kind: "error", message: "There is no open pocket to take money out of." });
        return;
      }
      // Every channel of the pocket: CKB, and each token it holds (RUSD, wBTC). Taking everything
      // out closes each one still open (a closed CKB pocket can still hold tokens).
      const all = await p.balances();
      const ckbOpen = Boolean(all.ckb && !all.ckb.closed);
      const tokens: OpenToken[] = all.tokens.filter((t) => !t.closed).map((t) => ({ asset: t.asset, id: tokenId(t.asset), amount: t.balance.spendable }));
      if (!ckbOpen && tokens.length === 0) {
        // A close that finished while the person waited (blocks were slow): say so plainly, rather
        // than "no open pocket" as if nothing had happened (dependency-failure QA, 9 Dec).
        setView({ kind: "error", message: all.ckb?.closed
          ? "Your pocket is closed, and its money has gone back to the wallet it came from."
          : "There is no open pocket to take money out of." });
        return;
      }
      const destination = shortScript(await p.exitScript());
      setPocket(p);
      const amount = ckbOpen ? all.ckb?.balance.spendable ?? 0n : null;
      // A payment still moving blocks it; a decided one (a refunded hold still listed) does not.
      let moving = ckbOpen && await p.paymentsMoving();
      for (const t of tokens) moving = moving || await p.paymentsMoving(t.asset);
      setView({ kind: moving ? "blocked" : "ready", amount, tokens, destination });
    } catch (e) {
      setView({ kind: "error", message: friendlyError(e, "Your pocket couldn't be read just now. Nothing changed; please try again in a minute.") });
    }
  }

  async function handleTakeOut() {
    if (!pocket || view.kind !== "ready") return;
    const { amount, tokens } = view;
    try {
      let reserveBack: bigint | null = null;
      if (tokens.length) {
        // Tokens first, while the CKB pocket is still there to fall back on, then their fee reserve.
        for (const t of tokens) {
          setView({ kind: "working", step: `Closing your ${t.asset.name} pocket with the hub…` });
          await pocket.takeOut(undefined, t.asset);
        }
        setView({ kind: "working", step: "Sending back the CKB set aside for fees…" });
        reserveBack = (await pocket.returnFeeReserve().catch(() => null))?.amount ?? null;
      }
      let fee = 0n;
      if (amount !== null) {
        setView({ kind: "working", step: "Closing your pocket with the hub…" });
        fee = (await pocket.takeOut()).closeFee;
      }
      setView({ kind: "done", amount, fee, tokens, reserveBack });
    } catch (e) {
      if (e instanceof TakeOutBlocked) { await handleCheck(); return; }
      setView({ kind: "error", message: friendlyError(e, "Your pocket couldn't be closed just now. Your money is safe in it; check again in a few minutes.") });
    }
  }

  /** What is coming out, in words: "395 CKB", "5 RUSD and 1,000 sats", or all of them. */
  const what = (amount: bigint | null, tokens: OpenToken[]) =>
    [amount !== null ? `${formatCkb(amount)} CKB` : null, ...tokens.map((t) => formatAmount(t.amount, t.id))].filter(Boolean).join(" and ");

  return (
    <div className="phone pocket-page" style={{ background: "var(--matcha-light)" }}>
      <header className="pocket-scene short" style={tileVar("/art/boardfpocketoutready-1.svg")}>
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
        {view.kind === "locked" && (
          <LastKnownCard lastKnown={lastKnown} line={`Open your ${role === "helper" ? "helper" : "pocket"} to see exactly what you can take out. Nothing moves until you confirm.`} />
        )}
        {(view.kind === "ready" || view.kind === "blocked") && (
          <>
            {view.kind === "ready" ? (
              <div className="note-row ok"><Svg svg={OUT[1]} /><p>Nothing is moving right now, so you can take everything out.</p></div>
            ) : (
              <div className="note-row wait" data-testid="takeout-blocked"><Svg svg={OUT[1]} /><p>A payment is still on its way through your pocket. Taking money out opens once it finishes.</p></div>
            )}
            <div className="card">
              {view.amount !== null && <div className="kv"><span>Ready in your pocket</span><span className="display" data-testid="takeout-amount">{formatCkb(view.amount)} CKB</span></div>}
              {view.tokens.map((t) => (
                <div key={t.id} className="kv"><span>{t.id === "wbtc" ? "Bitcoin (wBTC) in your pocket" : "RUSD in your pocket"}</span><span className="display" data-testid={`takeout-${t.id}`}>{formatAmount(t.amount, t.id)}</span></div>
              ))}
              {view.tokens.length > 0 && <p className="sub" style={{ margin: 0 }}>The CKB your {view.tokens.map((t) => t.asset.name).join(" and ")} {view.tokens.length > 1 ? "pockets" : "pocket"} set aside and the fee reserve come back with it.</p>}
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
            <p className="lead">
              {what(view.amount, view.tokens)} {(view.amount !== null ? 1 : 0) + view.tokens.length > 1 ? "are" : "is"} leaving your pocket for your wallet
              {view.amount !== null ? `, less a network fee of ${formatCkb(view.fee)} CKB` : ""}
              {view.reserveBack !== null ? `, with ${formatCkb(view.reserveBack)} CKB from the fee reserve` : ""}. Your pocket is now closed.
            </p>
          </div>
        )}
        {view.kind === "working" && <p className="lead" role="status" aria-live="polite">{view.step}</p>}
        {view.kind === "error" && <div className="alert" role="alert">{view.message}</div>}
        <div style={{ flexGrow: 1 }} />
        {view.kind === "locked" || view.kind === "error" ? (
          <button type="button" className="btn" onClick={handleCheck}>Check my pocket</button>
        ) : view.kind === "ready" ? (
          <button type="button" className="btn long" onClick={handleTakeOut}><Svg svg={OUT[8]} />Take out {what(view.amount, view.tokens)} and close my pocket</button>
        ) : view.kind === "blocked" ? (
          <button type="button" className="btn second" onClick={handleCheck}>Check again</button>
        ) : view.kind === "done" ? (
          <Link href="/pocket" className="btn second">Back to my pocket</Link>
        ) : null}
      </main>
    </div>
  );
}
