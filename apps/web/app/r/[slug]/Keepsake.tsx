"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatAmount } from "@tsunagu/core";
import type { KeepsakeView } from "@/lib/keepsakes";
import { explorerAddress, explorerTx } from "@/lib/keepsake-chain";
import {
  connectKeepsakeWallet, giveKeepsake, meltKeepsake, mintKeepsake, openHeldUnlock, prepareKeepsake, proveHolder,
  type HolderAccess, type KeepsakeWallet, type KeepsakeWalletKind, type MintPlan,
} from "@/lib/keepsake-client";
import { friendlyError, PersonError } from "@/lib/person-error";
import { LocalTime } from "../../_ui/LocalTime";
import { LocalPrice } from "../../_ui/LocalPrice";

type Props = { slug: string; initial: KeepsakeView; walletKinds: KeepsakeWalletKind[]; itemName: string };

const ckb = (shannons: string | bigint) => formatAmount(BigInt(shannons), "ckb");
/** A balance, rounded down to 2 decimals so it is never overstated (ADR-41). */
const balanceText = (shannons: bigint) => formatAmount((shannons / 1_000_000n) * 1_000_000n, "ckb");
const short = (s: string, head = 10, tail = 6) => (s.length > head + tail + 1 ? `${s.slice(0, head)}…${s.slice(-tail)}` : s);
const WALLET_LABEL: Record<KeepsakeWalletKind, string> = { joyid: "Connect JoyID", "test-key": "Use a QA test wallet (testnet)", dev: "Use my test wallet (dev chain)" };

/** What holding it lets you do, per kind, in one sentence. */
const HOLDER_PROMISE: Record<string, string> = {
  unlock: "Whoever holds it can open the file, from any device, by signing with the wallet that holds it.",
  membership: "Whoever holds it can show this paid club month, by signing with the wallet that holds it.",
  edition: "It carries your edition number, and moves with it if you give it away.",
};

/**
 * "Keep it on chain" (PLAN 10.4): the buyer keeps a paid receipt as a Spore in their own CKB wallet.
 * The CKB it locks is stated before anything is signed, and comes back on melt. Once kept, whoever
 * holds it proves so by signing, opens what it bought, can give it on, or melt it.
 */
export function Keepsake({ slug, initial, walletKinds, itemName }: Props) {
  const [view, setView] = useState<KeepsakeView>(initial);
  const [wallet, setWallet] = useState<KeepsakeWallet | null>(null);
  const [plan, setPlan] = useState<MintPlan | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [access, setAccess] = useState<HolderAccess | null>(null);
  const [opened, setOpened] = useState<{ url: string; mime: string; fileName: string } | null>(null);
  const [giftTo, setGiftTo] = useState("");
  const [confirmMelt, setConfirmMelt] = useState(false);
  const [open, setOpen] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  useEffect(() => () => { if (opened) URL.revokeObjectURL(opened.url); }, [opened]);

  const reload = useCallback(async () => {
    const r = await fetch(`/api/keepsakes/r/${slug}`, { cache: "no-store" });
    if (r.ok && live.current) setView((await r.json()) as KeepsakeView);
  }, [slug]);

  // Follow a mint, gift or melt until the chain has it.
  const k = view.keepsake;
  const moving = k ? k.status === "minting" || (k.lastAction !== "mint" && k.lastTxStatus === "pending") : false;
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => { void reload(); }, 3000);
    return () => clearInterval(t);
  }, [moving, reload]);

  if (!view.enabled || !view.chain) return null;
  const chain = view.chain;

  async function run(label: string, work: () => Promise<void>) {
    setError(null);
    setStep(label);
    try { await work(); } catch (e) { setError(friendlyError(e, "That didn't work, and nothing was taken. Try again.")); }
    finally { if (live.current) setStep(null); }
  }

  /** What the wallet can spend after its own transaction (the chain counts it once it lands). */
  async function refreshBalance(w: KeepsakeWallet): Promise<void> {
    const balance = await w.signer.getBalance().catch(() => w.balance);
    if (live.current) setWallet({ ...w, balance });
  }

  async function connect(kind: KeepsakeWalletKind): Promise<KeepsakeWallet> {
    const w = await connectKeepsakeWallet(chain, kind);
    setWallet(w);
    return w;
  }

  /** Buyer: connect, then the server sets the mint up and the exact CKB is shown before signing. */
  const startKeep = (kind: KeepsakeWalletKind) => run("Connecting your wallet…", async () => {
    const w = await connect(kind);
    setStep("Getting your keepsake ready…");
    setPlan(await prepareKeepsake(slug, w, () => setStep("Making this creator's keepsake collection on chain. This takes a moment…")));
  });

  const sign = () => run("Approve in your wallet…", async () => {
    if (!wallet || !plan) return;
    // Read the wallet again: the balance shown may be from before another transaction (QA area I F11).
    const balance = await wallet.signer.getBalance().catch(() => wallet.balance);
    if (live.current) setWallet({ ...wallet, balance });
    if (balance < BigInt(plan.capacity) + 100_000n) {
      throw new PersonError(`Your wallet has ${ckb(balance)}; keeping this needs ${ckb(plan.capacity)} plus a tiny fee. Add CKB to your wallet, then try again. Nothing was taken.`);
    }
    try {
      await mintKeepsake(slug, wallet, plan);
    } catch (e) {
      // The wallet's own "not enough" (spendable CKB can be less than the balance: some may be locked in other cells).
      const short = /Insufficient CKB, need ([\d.]+) extra CKB/i.exec(e instanceof Error ? e.message : String(e));
      if (short) throw new PersonError(`Your wallet needs about ${Math.ceil(Number(short[1]))} more CKB it can spend to keep this. Add some, then try again. Nothing was taken.`);
      throw e;
    }
    setPlan(null);
    await Promise.all([reload(), refreshBalance(wallet)]);
  });

  const prove = (kind: KeepsakeWalletKind) => run("Sign in your wallet to show it's yours…", async () => {
    const w = wallet?.kind === kind ? wallet : await connect(kind);
    void refreshBalance(w);
    setAccess(null);
    setOpened(null);
    if (!k) return;
    setAccess(await proveHolder(k.id, w));
  });

  const openFile = () => run("Opening…", async () => {
    if (access?.kind === "unlock") setOpened(await openHeldUnlock(access));
  });

  const give = () => run("Approve the gift in your wallet…", async () => {
    if (!wallet || !k?.sporeId) return;
    await giveKeepsake(k.id, k.sporeId, chain, wallet, giftTo);
    setAccess(null);
    setOpened(null);
    setGiftTo("");
    await Promise.all([reload(), refreshBalance(wallet)]);
  });

  const melt = () => run("Approve the melt in your wallet…", async () => {
    if (!wallet || !k?.sporeId) return;
    await meltKeepsake(k.id, k.sporeId, chain, wallet);
    setAccess(null);
    setOpened(null);
    setConfirmMelt(false);
    await Promise.all([reload(), refreshBalance(wallet)]);
  });

  const kind = view.kind ?? "unlock";
  const walletLine = wallet && (
    <div className="keepsake-wallet" data-testid="keepsake-wallet">
      <span>{k && !access ? "Your wallet. Share this address to be given a keepsake" : "Your wallet"}</span>
      <code data-testid="keepsake-wallet-address">{wallet.address}</code>
      <span>{balanceText(wallet.balance)} to spend</span>
    </div>
  );
  const walletButtons = (label: (k: KeepsakeWalletKind) => string, act: (k: KeepsakeWalletKind) => void) => (
    <div className="keepsake-actions">
      {walletKinds.map((w, i) => (
        <button key={w} type="button" className={`btn${i > 0 ? " second" : ""}`} disabled={Boolean(step)} onClick={() => act(w)}>{label(w)}</button>
      ))}
    </div>
  );

  // ---- Not kept yet ----
  if (!k) {
    if (!view.canKeep) return null;
    return (
      <section className="keepsake" data-testid="keepsake-card" data-state="offer" aria-labelledby="keepsake-title">
        <div className="keepsake-head">
          <span className="keepsake-seal" aria-hidden="true">刻</span>
          <div><h2 id="keepsake-title" className="display">Keep it on chain</h2><span className="keepsake-sub">Optional: a collector&apos;s keepsake of your {itemName}</span></div>
        </div>
        {!open ? (
          <>
            <p>It stays yours even if Tsunagu goes away, and you can give it to someone. {HOLDER_PROMISE[kind]}</p>
            <p className="keepsake-cost" data-testid="keepsake-estimate">It needs a deposit of about <strong>{ckb(view.estimate ?? "0")}</strong><LocalPrice shannons={view.estimate ?? "0"} /> from a CKB wallet of your own (not your Tsunagu pocket). The deposit stays with the keepsake, and all of it comes back if you ever melt it, which removes the keepsake from the chain. You don&apos;t need it: your purchase and this receipt are yours either way.</p>
            <button type="button" className="btn second" data-testid="keepsake-keep" onClick={() => setOpen(true)}>Keep it on chain</button>
          </>
        ) : !plan ? (
          <>
            <p>Connect the CKB wallet that will hold it. You&apos;ll see exactly what it locks before you sign anything.</p>
            {walletButtons((w) => WALLET_LABEL[w], (w) => { void startKeep(w); })}
            {walletLine}
          </>
        ) : (
          <>
            {walletLine}
            <div className="keepsake-lock" data-testid="keepsake-locks" data-shannons={plan.capacity}>
              <span>Locks in your wallet</span><strong>{ckb(plan.capacity)}</strong>
              <span>Back when you melt it (remove it from the chain)</span><strong>All {ckb(plan.capacity)}</strong>
              <span>Network fee</span><strong>Under 0.001 CKB</strong>
            </div>
            <p className="keepsake-fine">The keepsake holds this receipt&apos;s record and the payment&apos;s hash, never the {kind === "unlock" ? "file" : "item"} itself. Tsunagu signs it as genuine because this payment is paid{kind === "unlock" ? <>, and keeps this purchase&apos;s key so whoever holds it can open the file</> : null}.</p>
            <button type="button" className="btn" data-testid="keepsake-sign" disabled={Boolean(step)} onClick={() => { void sign(); }}>Sign and keep it · {ckb(plan.capacity)}</button>
          </>
        )}
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {error && <div className="alert" role="alert">{error}</div>}
      </section>
    );
  }

  // ---- Kept on chain ----
  const statusLabel = k.status === "minting" ? "On its way" : k.status === "melted" ? "Melted" : moving ? (k.lastAction === "gift" ? "Gift on its way" : "Melting") : "On chain";
  const txLink = (hash: string) => {
    const url = explorerTx(chain.network, hash);
    return url ? <a href={url} target="_blank" rel="noopener noreferrer">{short(hash)}</a> : <code>{short(hash)}</code>;
  };
  const holderLink = k.holder ? (explorerAddress(chain.network, k.holder.address)
    ? <a href={explorerAddress(chain.network, k.holder.address) as string} target="_blank" rel="noopener noreferrer">{short(k.holder.address, 12, 6)}</a>
    : <code>{short(k.holder.address, 12, 6)}</code>) : null;
  return (
    <section className="keepsake" data-testid="keepsake-card" data-state={k.status} aria-labelledby="keepsake-title">
      <div className="keepsake-head">
        <span className="keepsake-seal" aria-hidden="true">刻</span>
        <div><h2 id="keepsake-title" className="display">{k.status === "melted" ? "Melted keepsake" : "Kept on chain"}</h2><span className="keepsake-sub">A keepsake of this {itemName}</span></div>
        <span className={`pill ${k.status === "live" && !moving ? "ok" : "wait"}`} data-testid="keepsake-status">{statusLabel}</span>
      </div>
      <div className="keepsake-rows">
        {k.sporeId && <div className="ticket-row"><span>Keepsake id</span><strong><code data-testid="keepsake-spore">{short(k.sporeId)}</code></strong></div>}
        <div className="ticket-row"><span>{k.status === "melted" ? "Locked, now returned" : "Locks"}</span><strong>{ckb(k.capacity)}</strong></div>
        {k.holder && <div className="ticket-row"><span>Held by</span><strong data-testid="keepsake-holder" data-args={k.holder.args}>{holderLink}</strong></div>}
        {k.mintTxHash && <div className="ticket-row"><span>Kept in</span><strong>{txLink(k.mintTxHash)}</strong></div>}
        {k.lastTxHash && k.lastAction !== "mint" && <div className="ticket-row"><span>{k.lastAction === "gift" ? "Last given in" : "Melted in"}</span><strong>{txLink(k.lastTxHash)}</strong></div>}
      </div>
      {k.status === "melted" ? (
        <p data-testid="keepsake-melted">Melted. Its {ckb(k.capacity)} went back to the wallet that held it. This receipt itself stays.</p>
      ) : k.status === "minting" ? (
        <p>Your wallet sent it. It shows here as soon as the chain takes it.</p>
      ) : (
        <>
          <p>{HOLDER_PROMISE[kind]}</p>
          {!access && walletButtons((w) => (w === "joyid" ? "I hold it: sign with JoyID" : w === "dev" ? "I hold it: sign with my test wallet" : "I hold it: sign with a QA wallet"), (w) => { void prove(w); })}
          {walletLine}
          {access && <HolderPanel access={access} opened={opened} onOpen={() => { void openFile(); }} busy={Boolean(step)} />}
          {access && (
            <div className="keepsake-holder-actions">
              <label className="keepsake-label" htmlFor="keepsake-gift-to">Give it to a CKB address</label>
              <div className="field"><input id="keepsake-gift-to" data-testid="keepsake-gift-to" value={giftTo} onChange={(e) => setGiftTo(e.target.value)} placeholder={chain.network === "mainnet" ? "ckb1…" : "ckt1…"} autoComplete="off" spellCheck={false} /></div>
              <p className="keepsake-fine">Whoever you give it to holds it from then on, with everything it opens; you no longer do. It keeps its {ckb(k.capacity)}.</p>
              <button type="button" className="btn second" data-testid="keepsake-give" disabled={Boolean(step) || giftTo.trim().length < 20 || moving} onClick={() => { void give(); }}>Give it</button>
              {!confirmMelt ? (
                <button type="button" className="btn second plain" data-testid="keepsake-melt" disabled={Boolean(step) || moving} onClick={() => setConfirmMelt(true)}>Melt it and get {ckb(k.capacity)} back</button>
              ) : (
                <div className="alert" role="alertdialog" aria-label="Melt the keepsake">
                  <p style={{ margin: "0 0 10px" }}>Melting destroys the keepsake for good: nobody can open or give it any more. {ckb(k.capacity)} goes back to your wallet. This receipt stays.</p>
                  <div className="keepsake-actions">
                    <button type="button" className="btn" data-testid="keepsake-melt-confirm" disabled={Boolean(step)} onClick={() => { void melt(); }}>Melt it</button>
                    <button type="button" className="btn second plain" onClick={() => setConfirmMelt(false)}>Keep it</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {error && <div className="alert" role="alert" data-testid="keepsake-error">{error}</div>}
    </section>
  );
}

function HolderPanel({ access, opened, onOpen, busy }: { access: HolderAccess; opened: { url: string; mime: string; fileName: string } | null; onOpen: () => void; busy: boolean }) {
  if (access.kind === "unlock") {
    return (
      <div className="keepsake-pass" data-testid="keepsake-holder-ok">
        <span className="keepsake-pass-kicker">You hold it 所有</span>
        {opened ? (
          <div data-testid="keepsake-opened" style={{ display: "grid", gap: 8 }}>
            {opened.mime.startsWith("image/") && <img src={opened.url} alt="" style={{ width: "100%", borderRadius: 14, border: "2px solid var(--ink)" }} />}
            {opened.mime.startsWith("video/") && <video src={opened.url} controls playsInline style={{ width: "100%", borderRadius: 14 }} />}
            {opened.mime.startsWith("audio/") && <audio src={opened.url} controls style={{ width: "100%" }} />}
            <a href={opened.url} download={opened.fileName} className="btn second plain" data-testid="keepsake-download">Save {opened.fileName}</a>
          </div>
        ) : (
          <button type="button" className="btn" data-testid="keepsake-open" disabled={busy} onClick={onOpen} title={access.fileName}><span className="btn-filename">Open {access.fileName}</span></button>
        )}
      </div>
    );
  }
  if (access.kind === "membership") {
    return (
      <div className="keepsake-pass" data-testid="keepsake-holder-ok">
        <span className="keepsake-pass-kicker">Member pass 会員証</span>
        <strong className="display" style={{ fontSize: 20 }}>{access.club}</strong>
        <span>{access.creator ? `${access.creator}'s club · ` : ""}paid until <LocalTime iso={access.validUntil} style="date" /></span>
        {access.perks.length > 0 && <ul>{access.perks.map((p) => <li key={p}>{p}</li>)}</ul>}
      </div>
    );
  }
  return (
    <div className="keepsake-pass" data-testid="keepsake-holder-ok">
      <span className="keepsake-pass-kicker">You hold it 所有</span>
      <strong className="display" style={{ fontSize: 20 }}>{access.item}</strong>
      {access.edition && <span>{access.edition.quantity > 1 ? `Nos. ${access.edition.first}–${access.edition.first + access.edition.quantity - 1}` : `No. ${access.edition.first}`} of {access.edition.of}</span>}
    </div>
  );
}
