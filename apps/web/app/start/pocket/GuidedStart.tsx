"use client";

import {
  CKB_EXCHANGES, CKB_EXCHANGES_CHECKED, FAUCET_CLAIM_CKB, FAUCET_PAGE, fillableChoices, formatBalance, formatCkb, guideShortfall,
  guideStepNumber, guideSteps, SHANNONS_PER_CKB, type ExchangeLive, type GuidePosition, type GuideStep,
} from "@tsunagu/core";
import type { Pocket } from "@tsunagu/pocket";
import Link from "next/link";
import { INSTANT_WAIT_WORDS } from "@/lib/away-copy";
import { useCallback, useEffect, useRef, useState } from "react";
import { friendlyError, getPocket, openFunded, rememberKitKey, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { PersonError } from "@/lib/person-error";
import { recoveryStatus } from "@/lib/recovery-client";
import { useWalletFunding, WalletPanel } from "../../_ui/WalletFunding";
import { Svg } from "../../_ui/Svg";
import { ICONS as POCKET } from "../../_boards/F_Pocket";
import "./guide.css";

/** What GET /api/start answers (lib/onboarding.ts, GuideView). */
export type GuideViewJson = {
  network: "dev" | "testnet" | "mainnet";
  position: GuidePosition;
  wallet: { kind: "joyid" | "test-key" | "dev-funder"; address: string | null } | null;
  balance: string | null;
  balanceChecked: boolean;
  ready: string;
  faucet: { claimedAt: string | null; retryAt: string | null } | null;
  exchanges?: { status: Record<string, ExchangeLive>; checkedAt: string | null } | null;
};

type Props = { initial: GuideViewJson; settings: PocketSettings; rpId: string; next: string | null; lightningHref: string | null;
  /** Where `next` is, in words ("Mika's treat") and what the person was doing there ("send a treat"), when it could be named. */
  place?: { what: string; verb: string } | null;
  /** A fan (no page of their own, ADR-170): the pocket is what they pay from, not where they are paid. */
  fan?: boolean };

/** The dev funder fills a pocket with this (as on the pocket screen). */
const DEV_FUNDING = 500n * SHANNONS_PER_CKB;
const POCKET_CHOICES = [200n, 500n, 1000n].map((c) => c * SHANNONS_PER_CKB);
/** How often the money step reads the wallet's balance while waiting. */
const POLL_MS = 5000;
/** After this long with test money asked for and not there yet, say it is slower than usual. */
const SLOW_FAUCET_MS = 3 * 60_000;

const STEP_TITLE: Record<GuideStep, string> = { wallet: "Make your wallet", money: "Get some CKB", pocket: "Open your pocket" };

/** A step's name; on the dev chain there is no wallet to make, so the first step says so (visual audit P2 #17). */
function stepTitle(step: GuideStep, view: GuideViewJson): string {
  // Named "ready" only once it is chosen: before that the step is to use it (creator audit P3-26).
  if (step === "wallet" && view.network === "dev") return view.wallet ? "Your test wallet is ready" : "Use the test wallet";
  if (step === "money" && view.wallet?.kind === "dev-funder") return "Test money";
  return STEP_TITLE[step];
}

function stepDetail(step: GuideStep, view: GuideViewJson, fan = false): string {
  if (step === "wallet") return view.network === "dev" ? "The test wallet stands in on this test network" : "Where your money waits before your pocket";
  if (step === "money") return view.network === "testnet" ? "Free test money, one tap" : view.network === "dev" ? "Test money for trying things out" : "Buy a little CKB";
  return fan ? "Where you pay from, with your passkey" : "Where people pay you, straight to you";
}

async function getView(exchanges: boolean): Promise<GuideViewJson> {
  const r = await fetch(`/api/start${exchanges ? "?exchanges=1" : ""}`, { cache: "no-store" });
  if (!r.ok) throw new PersonError("Tsunagu couldn't check where you are just now.");
  return (await r.json()) as GuideViewJson;
}

async function post(body: Record<string, unknown>): Promise<GuideViewJson> {
  const r = await fetch("/api/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as GuideViewJson & { error?: string };
  if (!r.ok) throw new PersonError(j.error ?? "Something went wrong. Please try again.");
  return j;
}

function noteFailure(step: "wallet" | "pocket", reason: string): void {
  void fetch("/api/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "failed", step, reason }) }).catch(() => undefined);
}

/** The guided start (PLAN 10.2): three steps, each saved on the server as it is done. */
export function GuidedStart({ initial, settings, rpId, next, lightningHref, place = null, fan = false }: Props) {
  const [view, setView] = useState<GuideViewJson>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [status, setStatus] = useState("");
  const [amount, setAmount] = useState<bigint>(POCKET_CHOICES[1] as bigint);
  const funding = useWalletFunding(settings);
  const pocketRef = useRef<Pocket | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const position = view.position;
  const stepNo = guideStepNumber(position);
  const balance = view.balance === null ? null : BigInt(view.balance);

  // Move focus to the step's heading when the step changes, so a screen reader hears where they are.
  const shown = useRef(position);
  useEffect(() => {
    if (shown.current !== position) headingRef.current?.focus();
    shown.current = position;
  }, [position]);

  const refresh = useCallback(async () => {
    try {
      setView(await getView(view.network === "mainnet"));
      setCheckFailed(false);
    } catch {
      setCheckFailed(true);
    }
  }, [view.network]);

  // Back and Forward can bring back an older copy of this page (the browser's or the router's cache):
  // read where the person really is whenever the page is shown again.
  useEffect(() => {
    void refresh();
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) void refresh(); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [refresh]);

  // While waiting for money, read the wallet's balance every few seconds; the step moves on by itself when it lands.
  useEffect(() => {
    if (position !== "money") return;
    const t = setInterval(() => { void refresh(); }, POLL_MS);
    return () => clearInterval(t);
  }, [position, refresh]);
  // The mainnet list's live check is read once the money step shows.
  useEffect(() => { if (position === "money" && view.network === "mainnet" && !view.exchanges) void refresh(); }, [position, view.network, view.exchanges, refresh]);

  // A wallet connected in this browser (JoyID or a test key) is saved as the person's wallet.
  const savedFor = useRef<string | null>(null);
  useEffect(() => {
    const w = funding.wallet;
    if (!w || position !== "wallet" || savedFor.current === w.address) return;
    savedFor.current = w.address;
    setBusy(true); setError(null);
    post({ action: "wallet", kind: w.kind, address: w.address })
      .then(setView, (e: unknown) => { savedFor.current = null; setError(friendlyError(e)); })
      .finally(() => setBusy(false));
  }, [funding.wallet, position]);
  useEffect(() => { if (funding.problem) noteFailure("wallet", "connect"); }, [funding.problem]);

  async function chooseDevFunder() {
    setBusy(true); setError(null);
    try {
      setView(await post({ action: "wallet", kind: "dev-funder" }));
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function askFaucet() {
    setBusy(true); setError(null);
    try {
      setView(await post({ action: "faucet" }));
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function checkNow() {
    setBusy(true); setError(null);
    await refresh();
    setBusy(false);
  }

  async function openPocket() {
    setBusy(true); setError(null);
    const fromWallet = view.network !== "dev";
    try {
      if (fromWallet && !funding.wallet) throw new PersonError("Connect your wallet first. It fills your pocket.");
      setStatus("Approve with your face, fingerprint or screen lock…");
      const kitKey = await unlockKitKey(rpId);
      // A fresh passkey check: the pocket screen right after this opens without asking again (ADR-159).
      rememberKitKey(kitKey);
      setStatus("Opening your pocket…");
      // This account already has a pocket on another phone (or a recovery is running): that screen handles it.
      if (!(await getPocket(settings, kitKey, false))) {
        const st = await recoveryStatus();
        if (st.active || st.recovering) { window.location.assign("/pocket"); return; }
      }
      const pocket = await getPocket(settings, kitKey, true);
      if (!pocket) throw new PersonError("Could not open your pocket");
      if (!pocket.channelId || (await pocket.isClosed())) {
        const wallet = fromWallet ? await funding.source() : undefined;
        await openFunded(pocket, settings, fromWallet ? amount : DEV_FUNDING, setStatus, wallet);
      }
      await pocket.fillHashPool();
      pocketRef.current = pocket;
      setStatus("");
      setView(await getView(false));
    } catch (e) {
      setStatus("");
      setError(friendlyError(e));
      noteFailure("pocket", e instanceof PersonError ? "refused" : "error");
    } finally {
      setBusy(false);
    }
  }

  const steps = guideSteps(position);
  return (
    <div className="phone guide-page">
      <header className="pocket-scene">
        <img src="/art/boardfpocket-1.svg" alt="" />
        <img src="/art/boardfpocket-2.svg" alt="" />
        <Link href={next ?? "/home"} aria-label={next ? (place ? `Back to ${place.what}` : "Back to where you were") : "Back home"} className="round-btn press top-left"><Svg svg={POCKET[0]} /></Link>
        <span lang="ja" aria-hidden="true" className="tate-tag display">はじめの一歩</span>
      </header>
      <main className="pocket-body guide-body">
        {/* Its own count, after sign-up's three steps: "Pocket · 1 of 3", never a second "Step 1 of 3". */}
        <span className="chip guide-chip" data-testid="guide-step">{stepNo ? `Pocket · ${stepNo} of 3` : "All set"}</span>
        <h1 className="title" tabIndex={-1} ref={headingRef}>{position === "done" ? "Your pocket is open" : stepTitle(position, view)}</h1>
        <ol className="steps guide-steps" aria-label="Getting started">
          {steps.map((s, i) => (
            <li key={s.step} data-testid={`guide-${s.step}`} data-state={s.state}>
              <div className={`step${s.state === "done" ? " done" : ""}${s.state === "current" ? " current" : ""}`} aria-current={s.state === "current" ? "step" : undefined}>
                <span className="num" aria-hidden="true">{s.state === "done" ? "✓" : i + 1}</span>
                <span className="grow">
                  <strong>{stepTitle(s.step, view)}</strong>
                  <span className="sub">{s.state === "done" ? doneNote(s.step, view, balance) : stepDetail(s.step, view, fan)}</span>
                </span>
                <span className="sr-only">{s.state === "done" ? "Done" : s.state === "current" ? "You are here" : "Not yet"}</span>
              </div>
            </li>
          ))}
        </ol>

        {position === "wallet" && <WalletStep view={view} busy={busy} onDevFunder={chooseDevFunder} funding={funding} settings={settings} />}
        {position === "money" && (
          <MoneyStep view={view} balance={balance} busy={busy} checkFailed={checkFailed} lightningHref={lightningHref}
            onFaucet={askFaucet} onCheck={checkNow} />
        )}
        {position === "pocket" && (
          <PocketStep view={view} balance={balance} busy={busy} amount={amount} setAmount={setAmount} funding={funding} settings={settings} onOpen={openPocket} fan={fan} />
        )}
        {position === "done" && (
          <section className="card guide-done" data-testid="guide-done" aria-live="polite">
            <span className="label">You&apos;re ready</span>
            <p className="lead">{fan ? "You can pay anyone on Tsunagu now, and only your passkey can move your money." : "People can pay you now, and you can pay anyone on Tsunagu. Money lands in your pocket straight away, and only your passkey can move it."}</p>
            {/* Back to exactly where they were, with what they typed still there (ADR-171). */}
            {next
              ? <><Link href={next} className="btn" data-testid="guide-return">{place ? `Back to ${place.what}` : "Back to where I was"}</Link><Link href="/pocket" className="btn second">Go to my pocket</Link></>
              : <><Link href="/pocket" className="btn">Go to my pocket</Link><Link href="/home" className="btn second">Back home</Link></>}
          </section>
        )}

        {status && <p className="lead guide-status" role="status" aria-live="polite">{status}</p>}
        {error && <div className="alert" role="alert" data-testid="guide-error">{error}</div>}
        {position !== "done" && <p className="hint">You can leave at any time. Your place is saved, so you&apos;ll carry on from this step.</p>}
      </main>
    </div>
  );
}

function doneNote(step: GuideStep, view: GuideViewJson, balance: bigint | null): string {
  if (step === "wallet") {
    const kind = view.wallet?.kind;
    // No wallet saved: the pocket was opened another way (ADR-100), so there is no wallet to name.
    return kind === "joyid" ? "JoyID wallet ready" : kind === "dev-funder" || kind === "test-key" ? "Ready" : "Done";
  }
  if (step === "money") {
    if (view.wallet?.kind === "dev-funder") return `${formatCkb(DEV_FUNDING)} CKB added`;
    return balance !== null && view.position === "pocket" ? `${formatBalance(balance, "ckb")} in your wallet` : "Done";
  }
  return "Done";
}

type Funding = ReturnType<typeof useWalletFunding>;

/** Rounds a shortfall up to the 0.01 CKB the balance is shown in, so "264.99 CKB" never sits beside "0.00000001 more". */
function roundUpToCent(shannons: bigint): bigint {
  const cent = SHANNONS_PER_CKB / 100n;
  return ((shannons + cent - 1n) / cent) * cent;
}

function WalletStep({ view, busy, onDevFunder, funding, settings }: { view: GuideViewJson; busy: boolean; onDevFunder: () => void; funding: Funding; settings: PocketSettings }) {
  if (view.network === "dev") {
    return (
      <section className="card" data-testid="guide-wallet-dev">
        <span className="label">On this test network</span>
        <p className="lead">Tsunagu&apos;s test wallet fills pockets here, so there&apos;s nothing to make. On the real network this is where you&apos;d make your own wallet with your face or fingerprint.</p>
        <button type="button" className="btn" onClick={onDevFunder} disabled={busy}>{busy ? "Setting it up…" : "Use the test wallet"}</button>
      </section>
    );
  }
  return (
    <>
      <section className="card">
        <span className="label">What&apos;s a wallet?</span>
        <p className="lead">It&apos;s where your money waits before it goes into your pocket, and where it comes back when you take it out. JoyID makes one with your face or fingerprint: no password, no secret words.</p>
        <p className="sub" style={{ margin: 0 }}>A JoyID window opens. Make your wallet there, then come back here.</p>
      </section>
      {busy ? <p className="lead" role="status">Saving your wallet…</p> : <WalletPanel funding={funding} settings={settings} />}
    </>
  );
}

function MoneyStep({ view, balance, busy, checkFailed, lightningHref, onFaucet, onCheck }: {
  view: GuideViewJson; balance: bigint | null; busy: boolean; checkFailed: boolean; lightningHref: string | null; onFaucet: () => void; onCheck: () => void;
}) {
  const ready = BigInt(view.ready);
  const empty = balance === null || balance === 0n;
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const claimedAt = view.faucet?.claimedAt ? new Date(view.faucet.claimedAt).getTime() : null;
  const waiting = view.faucet?.retryAt !== null && view.faucet?.retryAt !== undefined;
  const slow = claimedAt !== null && waiting && now - claimedAt > SLOW_FAUCET_MS;
  const address = view.wallet?.address ?? null;
  // The server tried the chain and couldn't read it (or this page's own check failed): say so, never "Checking…" for ever.
  const unreadable = checkFailed || (view.wallet !== null && !view.balanceChecked);

  async function copyAddress() {
    if (!address) return;
    await navigator.clipboard?.writeText(address).then(() => setCopied(true), () => setCopied(false));
  }

  return (
    <>
      {/* No CKB yet: paying someone doesn't need any. Lightning is offered first (PLAN 10.2). */}
      {empty && lightningHref && (
        <section className="card guide-lightning" data-testid="guide-lightning">
          <span className="label">Only here to pay someone?</span>
          <p className="lead">You don&apos;t need CKB or a pocket to pay. Pay with Lightning from a Bitcoin wallet you already have.</p>
          <Link href={lightningHref} className="btn second" data-testid="guide-lightning-link">Pay with Lightning instead</Link>
        </section>
      )}

      <section className="card" data-testid="guide-balance" aria-live="polite">
        <span className="label">In your wallet</span>
        <div className="kv"><span>Now</span><strong data-testid="guide-balance-amount">{balance !== null ? formatBalance(balance, "ckb") : unreadable ? "Couldn't check yet" : "Checking…"}</strong></div>
        <div className="kv"><span>Needed for a pocket</span><strong>{formatCkb(ready)} CKB</strong></div>
        {balance !== null && balance < ready && <p className="sub" style={{ margin: 0 }}>About {formatBalance(roundUpToCent(guideShortfall(balance)), "ckb")} more. This page moves on by itself when it arrives.</p>}
        {unreadable && <p className="sub" role="alert" data-testid="guide-check-failed" style={{ margin: 0 }}>Tsunagu couldn&apos;t check your wallet just now. It keeps trying; your money is safe either way.</p>}
      </section>

      {view.network === "testnet" && (
        <section className="card" data-testid="guide-faucet">
          <span className="label">Free test money</span>
          <p className="lead">This is the test network, so CKB here is free. One tap asks the CKB test faucet for {FAUCET_CLAIM_CKB.toLocaleString("en-GB")} CKB.</p>
          {waiting
            ? <p className="lead" role="status" data-testid="guide-faucet-waiting">{slow ? "It's taking longer than usual. You can ask again once the button comes back." : "On its way. It usually arrives within two minutes."}</p>
            : <button type="button" className="btn" onClick={onFaucet} disabled={busy}>{busy ? "Asking…" : "Get free test money"}</button>}
          <p className="sub" style={{ margin: 0 }}>Or get it yourself on the <a href={FAUCET_PAGE} target="_blank" rel="noopener noreferrer">CKB test faucet</a> with your wallet address.</p>
          {address && <button type="button" className="btn second small" onClick={copyAddress}>{copied ? "Address copied" : "Copy my wallet address"}</button>}
        </section>
      )}

      {view.network === "mainnet" && (
        <section className="card" data-testid="guide-buy">
          <span className="label">Where to buy CKB</span>
          <p className="lead">Buy a little CKB on one of these, then send it to your wallet address. Send a small amount first to check it arrives.</p>
          <ul className="guide-exchanges">
            {CKB_EXCHANGES.map((e) => {
              const live = view.exchanges?.status[e.name] ?? "unknown";
              return (
                <li key={e.name}>
                  <a href={e.url} target="_blank" rel="noopener noreferrer"><strong>{e.name}</strong></a>
                  <span className="sub">Pay with: {e.payWith}</span>
                  <span className={`pill ${live === "trading" ? "ok" : live === "not-trading" ? "no" : "wait"}`}>{live === "trading" ? "Selling CKB now" : live === "not-trading" ? "Not selling CKB right now" : "Couldn't check"}</span>
                </li>
              );
            })}
          </ul>
          <p className="sub" style={{ margin: 0 }}>Each was checked to sell CKB on {new Date(`${CKB_EXCHANGES_CHECKED}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}; the labels are checked again live. Tsunagu isn&apos;t paid by any of them.</p>
          {address && <button type="button" className="btn second small" onClick={copyAddress}>{copied ? "Address copied" : "Copy my wallet address"}</button>}
        </section>
      )}

      <button type="button" className="btn second" onClick={onCheck} disabled={busy}>{busy ? "Checking…" : "Check my wallet now"}</button>
    </>
  );
}

function PocketStep({ view, balance, busy, amount, setAmount, funding, settings, onOpen, fan }: {
  view: GuideViewJson; balance: bigint | null; busy: boolean; amount: bigint; setAmount: (a: bigint) => void; funding: Funding; settings: PocketSettings; onOpen: () => void;
  /** Someone here to pay: how a creator's pocket takes money while the app is closed doesn't concern them. */
  fan: boolean;
}) {
  const fromWallet = view.network !== "dev";
  const choices = fromWallet && balance !== null ? fillableChoices(balance, POCKET_CHOICES) : POCKET_CHOICES;
  // Keep the choice to one the wallet can fill.
  useEffect(() => {
    if (fromWallet && choices.length > 0 && !choices.includes(amount)) setAmount(choices[choices.length - 1] as bigint);
  }, [fromWallet, choices, amount, setAmount]);
  return (
    <>
      <section className="card">
        <span className="label">Your pocket</span>
        <p className="lead">
          {fromWallet
            ? "Choose how much goes in. About 100 CKB of it is a deposit the network keeps while your pocket is open, so you can spend the rest; the deposit comes back to your wallet when you close it."
            : `Tsunagu's test money fills it with ${formatCkb(DEV_FUNDING)} CKB. About 100 CKB of it is a deposit the network keeps while your pocket is open, so you can spend about ${formatCkb(DEV_FUNDING - 100n * SHANNONS_PER_CKB)} CKB; the deposit comes back when you close it.`}
        </p>
        {fromWallet && !busy && (
          <div role="group" aria-label="Fill my pocket with" className="amount-grid three">
            {POCKET_CHOICES.map((c) => (
              <button key={c.toString()} type="button" aria-pressed={c === amount} className="amount press" disabled={!choices.includes(c)} onClick={() => setAmount(c)}>{formatCkb(c)} CKB</button>
            ))}
          </div>
        )}
      </section>
      {!fan && (
        <section className="card" data-testid="guide-away-note">
          <span className="label">While Tsunagu is closed</span>
          <p className="sub" style={{ margin: 0 }}>Your pocket lives on this phone, so it takes money while Tsunagu is open. A tip, sale or club month paid while it&apos;s closed waits {INSTANT_WAIT_WORDS} for you (Money shows the exact time), then goes back to the fan. Turn on notifications, or set up a helper on a computer later to take them for you.</p>
        </section>
      )}
      {fromWallet && (funding.approval || !funding.wallet) && <WalletPanel funding={funding} settings={settings} amount={amount} />}
      {!funding.approval && (
        <button type="button" className="btn" onClick={onOpen} disabled={busy || (fromWallet && !funding.wallet)}>
          {busy ? "Working…" : "Open my pocket"}
        </button>
      )}
      {fromWallet && !funding.wallet && !busy && <p className="sub" style={{ margin: 0 }}>Connect the same wallet again to approve filling your pocket.</p>}
    </>
  );
}
