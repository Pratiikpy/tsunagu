"use client";

import { formatAmount, formatCkb, HELD_LABEL, LIGHTNING_TAKE_OUT_TLC_LIMIT_MS } from "@tsunagu/core";
import { PAY_WAIT_MS, TOKEN_FEE_RESERVE_SHANNONS, tokenBalanceOf, tokenChannelCkbReserve, type Pocket, type PocketBalances, type Script } from "@tsunagu/pocket";
import { useEffect, useState, type ReactNode } from "react";
import { friendlyError, openTokenFunded, wbtcAsset, type PocketSettings } from "@/lib/pocket-client";
import type { FundingSource } from "@/lib/wallet";
import { PersonError } from "@/lib/person-error";
import { LocalPrice } from "../_ui/LocalPrice";

/** What a pocket opens its wBTC channel with: 1,000 sats (the server's minimum). */
const OPEN_WITH_SATS = 1_000n;
/** A stand-in shutdown lock of the usual size, to show the CKB a token pocket keeps (20-byte args). */
const TYPICAL_LOCK: Script = { code_hash: `0x${"00".repeat(32)}`, hash_type: "type", args: `0x${"00".repeat(20)}` };
const sats = (n: bigint) => formatAmount(n, "wbtc");

interface Quote { paymentHash: string; fiberInvoice: string; receiveSats: string; bridgeFeeSats: string; payFromPocket: string; routingFeeAtMost: string }

type View =
  | { kind: "idle" }
  | { kind: "working"; step: string }
  | { kind: "paste" }
  | { kind: "quote"; quote: Quote }
  | { kind: "sent"; quote: Quote; landed: boolean }
  | { kind: "error"; message: string };

type Props = {
  pocket: Pocket;
  settings: PocketSettings;
  balances: PocketBalances | null;
  /** The person's wallet for the wBTC and the CKB set aside; undefined uses the dev funder. */
  wallet: () => Promise<FundingSource | undefined>;
  approval: ReactNode;
  onChanged: () => void;
};

/**
 * Bitcoin beside CKB (PLAN 10.1, step 4): the creator's wBTC channel, which Lightning payments arrive
 * in. Turning it on opens the channel; while it is open her balance shows in sats, and she can take
 * it out to any Lightning invoice through the Cross-Chain Hub (send_btc).
 */
export function BitcoinPanel({ pocket, settings, balances, wallet, approval, onChanged }: Props) {
  const asset = wbtcAsset(settings);
  const [view, setView] = useState<View>({ kind: "idle" });
  const [invoice, setInvoice] = useState("");
  const [room, setRoom] = useState<bigint | null>(null);
  const held = tokenBalanceOf(balances, asset);
  const token = held?.ready ? held : null;
  const opening = Boolean(held && !held.closed && !held.ready);
  const spendable = token?.balance.spendable ?? 0n;

  // The hub's side of her wBTC channel: how much more she can receive over Lightning.
  useEffect(() => {
    let live = true;
    if (!asset || !token) { setRoom(null); return; }
    void pocket.channel(asset).then((c) => { if (live) setRoom(c?.remote_balance ? BigInt(c.remote_balance) : null); }).catch(() => undefined);
    return () => { live = false; };
  }, [pocket, asset, token?.balance.spendable, token?.channelId]);

  if (!asset) return null;
  const keeps = tokenChannelCkbReserve(TYPICAL_LOCK, asset);

  async function handleTurnOn() {
    try {
      setView({ kind: "working", step: "Getting your wallet ready…" });
      const source = await wallet();
      if (!settings.devChain && !source) throw new PersonError("Connect your CKB wallet first. Your wBTC comes from it.");
      await openTokenFunded(pocket, settings, OPEN_WITH_SATS, (step) => setView({ kind: "working", step }), source, "wbtc");
      setView({ kind: "idle" });
      onChanged();
    } catch (e) {
      setView({ kind: "error", message: friendlyError(e) });
    }
  }

  async function handleQuote() {
    try {
      setView({ kind: "working", step: "Asking the Lightning bridge…" });
      const r = await fetch("/api/pocket/lightning-out", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ invoice }) });
      const j = (await r.json().catch(() => ({}))) as Partial<Quote> & { error?: string };
      if (!r.ok || !j.paymentHash || !j.fiberInvoice || !j.payFromPocket) throw new PersonError(j.error ?? "The Lightning bridge didn't answer. Nothing was taken.");
      const quote = j as Quote;
      if (BigInt(quote.payFromPocket) > spendable) throw new PersonError(`This needs ${sats(BigInt(quote.payFromPocket))} from your pocket, with the fees; it has ${sats(spendable)}. Make a smaller invoice. Nothing was taken.`);
      setView({ kind: "quote", quote });
    } catch (e) {
      setView({ kind: "error", message: friendlyError(e) });
    }
  }

  async function handleSend(quote: Quote) {
    try {
      setView({ kind: "working", step: `Sending ${sats(BigInt(quote.receiveSats))} to your Lightning wallet…` });
      const outcome = await pocket.pay(quote.fiberInvoice, quote.paymentHash, BigInt(quote.payFromPocket), undefined, PAY_WAIT_MS, asset as NonNullable<typeof asset>, undefined, "sha256", LIGHTNING_TAKE_OUT_TLC_LIMIT_MS, BigInt(quote.routingFeeAtMost));
      if (outcome === "Failed") throw new PersonError("The bridge couldn't take it, so your wBTC stayed in your pocket. Nothing was taken.");
      // The bridge pays her Lightning invoice once her wBTC reaches it: follow its order.
      let landed = false;
      for (let i = 0; i < 40 && !landed; i++) {
        const s = (await (await fetch(`/api/pocket/lightning-out/${quote.paymentHash}`)).json().catch(() => ({}))) as { status?: string };
        if (s.status === "Failed") throw new PersonError("The bridge couldn't pay your Lightning invoice, so your wBTC comes back to your pocket. Nothing was lost.");
        landed = s.status === "Success";
        if (!landed) await new Promise((res) => setTimeout(res, 1500));
      }
      setInvoice("");
      setView({ kind: "sent", quote, landed });
      onChanged();
    } catch (e) {
      setView({ kind: "error", message: friendlyError(e) });
    }
  }

  const working = view.kind === "working";
  return (
    <section className="card btc-panel" aria-labelledby="btc-title" data-testid="btc-panel" style={{ gap: 10 }}>
      <span className="label" id="btc-title">Bitcoin · Lightning</span>
      {token ? (
        <>
          <div className="kv"><span>Ready to spend</span><span className="display" data-testid="wbtc-balance" data-channel-id={token.channelId} data-sats={spendable.toString()}>{sats(spendable)}<LocalPrice shannons={spendable} asset="wbtc" /></span></div>
          {token.balance.held > 0n && <div className="kv"><span>{HELD_LABEL}</span><strong>{sats(token.balance.held)}</strong></div>}
          {token.balance.onTheWay > 0n && <div className="kv"><span>On its way</span><strong>{sats(token.balance.onTheWay)}</strong></div>}
          {room !== null && <div className="kv"><span>Room to receive</span><strong data-testid="wbtc-room">{sats(room)}</strong></div>}
          <p className="sub" style={{ margin: 0 }}>Fans can pay you from any Lightning wallet. It arrives here as wBTC, counted in sats.</p>
          {view.kind === "paste" || (view.kind === "error" && invoice) ? (
            <>
              <label className="form-field"><span>A Lightning invoice from your own wallet</span>
                <textarea rows={3} value={invoice} data-testid="ln-out-invoice" placeholder="lnbc…" spellCheck={false} autoCapitalize="off" onChange={(e) => setInvoice(e.target.value)} /></label>
              <button type="button" className="btn" data-testid="ln-out-check" disabled={!invoice.trim()} onClick={handleQuote}>Check this invoice</button>
              <button type="button" className="btn second plain" onClick={() => { setInvoice(""); setView({ kind: "idle" }); }}>Cancel</button>
            </>
          ) : view.kind === "quote" ? (
            <>
              <div className="breakdown" data-testid="ln-out-quote">
                <div><span>Your Lightning wallet gets</span><strong>{sats(BigInt(view.quote.receiveSats))}</strong></div>
                <div><span>Lightning bridge fee</span><strong>{sats(BigInt(view.quote.bridgeFeeSats))}</strong></div>
                <div><span>Network fee, at most</span><strong>{sats(BigInt(view.quote.routingFeeAtMost))}</strong></div>
                <hr />
                <div><strong>From your pocket, at most</strong><span className="display" style={{ fontSize: 15 }}>{sats(BigInt(view.quote.payFromPocket))}</span></div>
              </div>
              <button type="button" className="btn" data-testid="ln-out-send" onClick={() => { void handleSend(view.quote); }}>Send {sats(BigInt(view.quote.receiveSats))}</button>
              <button type="button" className="btn second plain" onClick={() => setView({ kind: "idle" })}>Keep it</button>
            </>
          ) : view.kind === "sent" ? (
            <>
              <p className="lead" style={{ margin: 0 }} data-testid="ln-out-done">
                {view.landed ? `${sats(BigInt(view.quote.receiveSats))} reached your Lightning wallet.` : `${sats(BigInt(view.quote.receiveSats))} is on its way to your Lightning wallet. If the bridge can't pay it, your wBTC comes back here.`}
              </p>
              <button type="button" className="btn second" onClick={() => setView({ kind: "idle" })}>Done</button>
            </>
          ) : (
            <button type="button" className="btn second" data-testid="ln-out" disabled={working || spendable === 0n} onClick={() => setView({ kind: "paste" })}>Take out to a Lightning wallet</button>
          )}
        </>
      ) : opening && !working ? (
        <p className="lead" data-testid="wbtc-opening" style={{ margin: 0 }}>Your Bitcoin pocket is opening on the network. Keep this page open; it is ready in a minute or two.</p>
      ) : (
        <>
          <p className="lead" style={{ margin: 0 }}>Let fans pay you from any Bitcoin Lightning wallet, with no sign-up. You receive wBTC, counted in sats, and can take it out to Lightning.</p>
          <p className="sub" style={{ margin: 0 }} data-testid="wbtc-ckb-note">
            Your pocket opens with {sats(OPEN_WITH_SATS)} of wBTC from your wallet; Tsunagu&apos;s hub adds room for you to receive. Your wallet also sets aside about {formatCkb(keeps)} CKB for its place on the chain{held || (balances?.tokens.length ?? 0) > 0 ? "" : ` and a ${formatCkb(TOKEN_FEE_RESERVE_SHANNONS)} CKB fee reserve`}. These come back when you take it out.
          </p>
          <button type="button" className="btn" data-testid="turn-on-lightning" disabled={working} onClick={handleTurnOn}>Turn on Lightning payments</button>
          <p className="hint" style={{ margin: 0 }}>Instant payments only: treats, shop items, unlocks and bills. Group orders, goals and questions stay in CKB or RUSD.</p>
        </>
      )}
      {working && approval}
      {working && <p className="lead" role="status" aria-live="polite" style={{ margin: 0 }}>{view.step}</p>}
      {view.kind === "error" && <div className="alert" role="alert">{view.message}</div>}
    </section>
  );
}
