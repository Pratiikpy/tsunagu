"use client";

import type { LastKnown } from "@/lib/pocket-snapshot";
import { LastKnownCard } from "../LastKnownCard";
import { tileVar } from "../../_ui/SceneArt";
import { formatAmount, formatCkb, GUIDE_READY_SHANNONS, type AssetId } from "@tsunagu/core";
import { TakeOutBlocked, type Pocket, type PocketAsset } from "@tsunagu/pocket";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getPocket, recentKitKey, rememberKitKey, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { ICONS as OUT } from "../../_boards/F_PocketOutReady";
import { Svg } from "../../_ui/Svg";
import { friendlyError } from "@/lib/person-error";
import { LocalPrice } from "../../_ui/LocalPrice";
import { LocalTime } from "../../_ui/LocalTime";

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

/** A payment still on its way to her pocket, as the take-out screen names it. */
export interface Incoming { from: string; what: string; amount: string; assetId: AssetId; returnsAt: string | null }

/**
 * Take money out (design board F_PocketOutReady / F_PocketOut). On the chain a pocket's CKB can only
 * come out whole: Fiber v0.11 has no way to move part of a channel back to a wallet (no splicing),
 * so the CKB exit closes the pocket. Any amount can still leave over Lightning where it is on.
 */
export function TakeOut({ settings, rpId, role = "main", lastKnown = null, incoming = [], lightningOut = false }: { settings: PocketSettings; rpId: string; role?: "main" | "helper"; lastKnown?: LastKnown | null;
  /** Payments on their way to her (what blocks a take-out), from the server. */
  incoming?: Incoming[];
  /** Lightning take-outs exist on this network (any amount, from the pocket's Bitcoin row). */
  lightningOut?: boolean }) {
  const [view, setView] = useState<View>({ kind: "locked" });
  const [pocket, setPocket] = useState<Pocket | null>(null);

  // Coming from her open pocket a moment ago: read it straight away instead of asking again.
  const [fromMemory, setFromMemory] = useState(false);
  useEffect(() => {
    if (role === "main" && recentKitKey()) void handleCheck(true);
    // Once, on arrival: handleCheck reads the latest state itself.
  }, []);

  async function handleCheck(reuse = false) {
    try {
      setView({ kind: "working", step: "Unlocking your pocket…" });
      const remembered = reuse ? recentKitKey() : null;
      setFromMemory(Boolean(remembered));
      const key = remembered ?? await unlockKitKey(rpId);
      if (role === "main" && !remembered) rememberKitKey(key);
      const p = await getPocket(settings, key, false, role);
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
      // Closing the pocket always asks the passkey itself, even when the screen was read with the
      // key remembered from her pocket a moment ago.
      if (fromMemory) { setView({ kind: "working", step: "Confirm with your passkey…" }); await unlockKitKey(rpId); }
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
          <h1 className="display" style={{ margin: 0, fontSize: 22 }}>Take money out</h1>
          <p className="sub" style={{ margin: 0 }}>To your own CKB wallet, the whole pocket comes out at once: a pocket can&apos;t send part of its CKB back to a wallet yet.</p>
        </div>
        {view.kind === "locked" && (
          <LastKnownCard lastKnown={lastKnown} line={`Open your ${role === "helper" ? "helper" : "pocket"} to see exactly what you can take out. Nothing moves until you confirm.`} />
        )}
        {(view.kind === "ready" || view.kind === "blocked") && (
          <>
            {view.kind === "ready" ? (
              <div className="note-row ok"><Svg svg={OUT[1]} /><p>Nothing is moving right now, so you can take everything out.</p></div>
            ) : (
              <div className="note-row wait" data-testid="takeout-blocked"><Svg svg={OUT[1]} />
                {incoming.length > 0 ? (
                  <div>
                    <p style={{ margin: 0 }}>{incoming.length === 1 ? "A payment is" : `${incoming.length} payments are`} still on {incoming.length === 1 ? "its" : "their"} way to your pocket. Taking money out opens once {incoming.length === 1 ? "it lands or goes back" : "each lands or goes back"}: nothing of yours is lost meanwhile.</p>
                    <ul className="takeout-incoming" data-testid="takeout-incoming">
                      {incoming.map((w, i) => (
                        <li key={i}><strong>{w.from}</strong> · {w.what.toLowerCase()} · {formatAmount(BigInt(w.amount), w.assetId)}{w.returnsAt && <> · lands or goes back by <LocalTime iso={w.returnsAt} /></>}</li>
                      ))}
                    </ul>
                    <Link href="/money/waiting" className="see-all">Try accepting {incoming.length === 1 ? "it" : "them"} now</Link>
                  </div>
                ) : <p>A payment is still moving through your pocket. Taking money out opens once it finishes, usually within a minute.</p>}
              </div>
            )}
            <div className="card">
              {view.amount !== null && <div className="kv"><span>Ready in your pocket</span><span className="takeout-figure"><span className="display" data-testid="takeout-amount">{formatCkb(view.amount)} CKB</span><LocalPrice shannons={view.amount} /></span></div>}
              {view.tokens.map((t) => (
                <div key={t.id} className="kv"><span>{t.id === "wbtc" ? "Bitcoin (wBTC) in your pocket" : "RUSD in your pocket"}</span><span className="display" data-testid={`takeout-${t.id}`}>{formatAmount(t.amount, t.id)}</span></div>
              ))}
              {view.tokens.length > 0 && <p className="sub" style={{ margin: 0 }}>The CKB your {view.tokens.map((t) => t.asset.name).join(" and ")} {view.tokens.length > 1 ? "pockets" : "pocket"} set aside and the fee reserve come back with it.</p>}
              <hr className="rule" />
              <div className="kv"><span>Goes to</span><strong>The wallet you added money from ({view.destination})</strong></div>
              <div className="kv"><span>When</span><strong>A few minutes · small network fee</strong></div>
            </div>
            <div className="note-row dashed"><Svg svg={OUT[4]} /><p><strong>This closes your pocket.</strong> Your page stops taking payments until you set up a new one (it needs about {formatCkb(GUIDE_READY_SHANNONS)} CKB again).</p></div>
            {role === "main" && (
              <section className="card takeout-ways" aria-labelledby="takeout-ways-title" data-testid="takeout-ways">
                <h2 id="takeout-ways-title" className="label" style={{ margin: 0 }}>Other ways money leaves</h2>
                {lightningOut && <p className="sub" style={{ margin: 0 }}><strong>Any amount to a Lightning wallet</strong>, keeping your pocket open: from <Link href="/pocket">Take Bitcoin payments</Link> in your pocket, paste an invoice from your own wallet.</p>}
                <p className="sub" style={{ margin: 0 }}><strong>Pay anyone on Tsunagu</strong> from your pocket, any amount, and keep it open: their page, a bill, or <Link href="/settle">settling up</Link>.</p>
                <p className="sub" style={{ margin: 0 }}>To an exchange or a bank: take everything out to your wallet, then send it on from there.</p>
              </section>
            )}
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
          <button type="button" className="btn" onClick={() => void handleCheck()}>Check my pocket</button>
        ) : view.kind === "ready" ? (
          <button type="button" className="btn long" onClick={handleTakeOut}><Svg svg={OUT[8]} />Take out {what(view.amount, view.tokens)} and close my pocket</button>
        ) : view.kind === "blocked" ? (
          <button type="button" className="btn second" onClick={() => void handleCheck()}>Check again</button>
        ) : view.kind === "done" ? (
          <Link href="/pocket" className="btn second">Back to my pocket</Link>
        ) : null}
      </main>
    </div>
  );
}
