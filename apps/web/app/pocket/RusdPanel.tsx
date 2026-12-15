"use client";

import { formatAmount, formatBalance, formatCkb, HELD_LABEL } from "@tsunagu/core";
import { TakeOutBlocked, TOKEN_FEE_RESERVE_SHANNONS, tokenBalanceOf, tokenChannelCkbReserve, type Pocket, type PocketBalances, type Script } from "@tsunagu/pocket";
import { useState, type ReactNode } from "react";
import { friendlyError, openTokenFunded, rusdAsset, type PocketSettings } from "@/lib/pocket-client";
import type { FundingSource } from "@/lib/wallet";
import { PersonError } from "@/lib/person-error";

/** What a pocket's RUSD can be filled with, in base units (8 decimals). */
const RUSD_CHOICES = [10n, 50n, 100n].map((r) => r * 100_000_000n);
/** A stand-in shutdown lock of the usual size, to show the CKB a RUSD pocket keeps (20-byte args). */
const TYPICAL_LOCK: Script = { code_hash: `0x${"00".repeat(32)}`, hash_type: "type", args: `0x${"00".repeat(20)}` };

type View =
  | { kind: "idle" }
  | { kind: "working"; step: string }
  | { kind: "confirm-out" }
  | { kind: "out-done"; amount: bigint; reserveBack: bigint | null }
  | { kind: "error"; message: string };

type Props = {
  pocket: Pocket;
  settings: PocketSettings;
  balances: PocketBalances | null;
  /** The person's wallet for the RUSD and the CKB set aside; undefined uses the dev funder. */
  wallet: () => Promise<FundingSource | undefined>;
  /** Shown while a wallet approval is pending (the wallet panel with its Approve button). */
  approval: ReactNode;
  onChanged: () => void;
};

/**
 * RUSD beside CKB (PLAN Phase 9.6): a second channel in the token. Adding RUSD opens it from the
 * wallet; taking RUSD out closes it and sends back the tokens, the CKB it kept, and the fee reserve.
 */
export function RusdPanel({ pocket, settings, balances, wallet, approval, onChanged }: Props) {
  const asset = rusdAsset(settings);
  const [view, setView] = useState<View>({ kind: "idle" });
  const [amount, setAmount] = useState(RUSD_CHOICES[0] as bigint);
  if (!asset) return null;
  // The RUSD channel among the pocket's token channels (it may hold wBTC beside it, PLAN 10.1).
  const held = tokenBalanceOf(balances, asset);
  const token = held?.ready ? held : null;
  // Opened but not confirmed yet (this page keeps signing until it is): not spendable so far.
  const opening = Boolean(held && !held.closed && !held.ready);
  const keeps = tokenChannelCkbReserve(TYPICAL_LOCK, asset);

  async function handleAdd() {
    try {
      setView({ kind: "working", step: "Getting your wallet ready…" });
      const source = await wallet();
      if (!settings.devChain && !source) throw new PersonError("Connect your CKB wallet first. Your RUSD comes from it.");
      await openTokenFunded(pocket, settings, amount, (step) => setView({ kind: "working", step }), source);
      setView({ kind: "idle" });
      onChanged();
    } catch (e) {
      setView({ kind: "error", message: friendlyError(e) });
    }
  }

  async function handleTakeOut() {
    const held = token?.balance.spendable ?? 0n;
    try {
      setView({ kind: "working", step: "Closing your RUSD pocket with the hub…" });
      await pocket.takeOut(undefined, asset as NonNullable<typeof asset>);
      setView({ kind: "working", step: "Sending back the CKB set aside for fees…" });
      const back = await pocket.returnFeeReserve().catch(() => null);
      setView({ kind: "out-done", amount: held, reserveBack: back?.amount ?? null });
      onChanged();
    } catch (e) {
      setView({ kind: "error", message: e instanceof TakeOutBlocked ? e.message : friendlyError(e) });
    }
  }

  const working = view.kind === "working";
  return (
    <section className="card" aria-labelledby="rusd-title" data-testid="rusd-panel" style={{ gap: 10 }}>
      <span className="label" id="rusd-title">RUSD</span>
      {token ? (
        <>
          <div className="kv"><span>Ready to spend</span><span className="display" data-testid="rusd-balance" data-channel-id={token.channelId}>{formatAmount(token.balance.spendable, "rusd")}</span></div>
          {token.balance.held > 0n && <div className="kv"><span>{HELD_LABEL}</span><strong>{formatAmount(token.balance.held, "rusd")}</strong></div>}
          {token.balance.onTheWay > 0n && <div className="kv"><span>On its way</span><strong>{formatAmount(token.balance.onTheWay, "rusd")}</strong></div>}
          <p className="sub" style={{ margin: 0 }}>
            {formatBalance(token.ckbLocked + (balances?.feeReserve ?? 0n), "ckb")} is set aside while you hold RUSD. It comes back when you take RUSD out.
          </p>
          {view.kind === "confirm-out" ? (
            <>
              <p className="lead" style={{ margin: 0 }}>Send {formatAmount(token.balance.spendable, "rusd")} back to the wallet it came from? Your RUSD pocket closes; your CKB pocket stays open.</p>
              <button type="button" className="btn" data-testid="rusd-out-confirm" onClick={handleTakeOut}>Take out {formatAmount(token.balance.spendable, "rusd")}</button>
              <button type="button" className="btn second" onClick={() => setView({ kind: "idle" })}>Keep it</button>
            </>
          ) : (
            <button type="button" className="btn second" data-testid="rusd-out" disabled={working} onClick={() => setView({ kind: "confirm-out" })}>Take RUSD out</button>
          )}
        </>
      ) : opening && view.kind !== "working" ? (
        <p className="lead" data-testid="rusd-opening" style={{ margin: 0 }}>Your RUSD pocket is opening on the network. Keep this page open; it is ready in a minute or two.</p>
      ) : view.kind === "out-done" ? (
        <p className="lead" data-testid="rusd-out-done" style={{ margin: 0 }}>
          {formatAmount(view.amount, "rusd")} is on its way back to your wallet{view.reserveBack !== null ? `, with ${formatBalance(view.reserveBack, "ckb")} that was kept aside for network fees` : ""}. The CKB your RUSD pocket kept goes back too, less a small network fee.
        </p>
      ) : (
        <>
          <p className="lead" style={{ margin: 0 }}>Hold RUSD, a dollar stablecoin, beside your CKB to pay creators who take RUSD.</p>
          <div role="group" aria-label="RUSD to add" className="amount-grid three">
            {RUSD_CHOICES.map((c) => (
              <button key={c.toString()} type="button" aria-pressed={c === amount} className="amount press" disabled={working} onClick={() => setAmount(c)}>{formatAmount(c, "rusd")}</button>
            ))}
          </div>
          <p className="sub" style={{ margin: 0 }} data-testid="rusd-ckb-note">
            Your wallet also sets aside about {formatCkb(keeps)} CKB for the RUSD pocket&apos;s place on the chain and a {formatCkb(TOKEN_FEE_RESERVE_SHANNONS)} CKB fee reserve, so it can always close on its own. Both come back when you take RUSD out.
          </p>
          <button type="button" className="btn" data-testid="add-rusd" disabled={working} onClick={handleAdd}>Add {formatAmount(amount, "rusd")}</button>
        </>
      )}
      {working && approval}
      {working && <p className="lead" role="status" aria-live="polite" style={{ margin: 0 }}>{view.step}</p>}
      {view.kind === "error" && <div className="alert" role="alert">{view.message}</div>}
    </section>
  );
}
