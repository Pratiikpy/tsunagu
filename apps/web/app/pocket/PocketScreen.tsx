"use client";

import { formatAmount, formatBalance, formatCkb, formatTotals, HELD_LABEL, totalsFromStrings, type AssetId } from "@tsunagu/core";
import type { DisplayedBalance, Pocket, PocketBalances } from "@tsunagu/pocket";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { friendlyError, getPocket, openFunded, payRequest, recentKitKey, rememberKitKey, rusdAsset, unlockKitKey, wbtcAsset, type PocketSettings } from "@/lib/pocket-client";
import { tokenBalanceOf } from "@tsunagu/pocket";
import type { LastKnown } from "@/lib/pocket-snapshot";
import { PocketExtra } from "./PocketExtra";
import { tileVar } from "../_ui/SceneArt";
import { recoveryStatus } from "@/lib/recovery-client";
import { RecoverPocket } from "./RecoverPocket";
import { ClosureStatus } from "./ClosureStatus";
import { RusdPanel } from "./RusdPanel";
import { BitcoinPanel } from "./BitcoinPanel";
import { BackupStatus } from "./BackupStatus";
import { NotifyCard } from "../_ui/NotifyCard";
import { useWalletFunding, WalletPanel } from "../_ui/WalletFunding";
import { sealUnlockKeys } from "@/lib/unlock-client";
import { ICONS as POCKET } from "../_boards/F_Pocket";
import { Svg } from "../_ui/Svg";
import { LocalTime } from "../_ui/LocalTime";
import type { ActivityRow } from "./activity";
import { CurrencyPicker, LocalPrice } from "../_ui/LocalPrice";
import { PersonError } from "@/lib/person-error";
import { useReportAwayWhenGone } from "@/lib/pocket-presence";

type Phase = "locked" | "working" | "ready" | "closed" | "elsewhere" | "replaced" | "error";

const DEV_FUNDING = 50_000_000_000n;
/** What a first pocket can be filled with from the person's wallet, in CKB. */
const WALLET_CHOICES = [200n, 500n, 1000n].map((c) => c * 100_000_000n);
/**
 * What Fiber keeps aside from a new pocket for its closing cell, returned on close. Measured on the
 * dev chain (100 CKB for every funding: 200 → 100 spendable, 500 → 400); NOT VERIFIED on testnet.
 */
const EXPECTED_RESERVE = 100n * 100_000_000n;
const REFRESH_MS = 3000;
const DUTIES_MS = 30_000;
const CLOSED_CHECK_MS = 15_000;
const STAMP: Record<ActivityRow["status"], string> = { paid: "Paid", held: "Held", waiting: "Waiting", refunded: "Returned", failed: "Failed" };

/** A "+" only for money that came in: a failed or returned payment moved nothing (QA area H). */
function signed(amount: string, asset: AssetId, status: ActivityRow["status"]): string {
  const n = BigInt(amount);
  const abs = n < 0n ? -n : n;
  // At everyday precision in the list ("6.06 CKB"); the receipt keeps the exact amount (fan audit F-11).
  const shown = formatBalance(abs, asset);
  if (status === "failed" || status === "refunded") return shown;
  return n >= 0n ? `+${shown}` : shown;
}

type Props = {
  settings: PocketSettings; rpId: string; activity: ActivityRow[]; held: { count: number; totals: Record<string, string> };
  /** From the hub: a live channel exists (no wallet needed to open it), none, or unknown (null). */
  hasChannel: boolean | null;
  /** What the pocket last held, from the hub's records, shown before it is opened (null: unknown). */
  lastKnown: LastKnown | null;
  /** A fan (no page, ADR-170): the pocket is for paying, so the receiving rows step back. */
  fan?: boolean;
};

const RUSD_ICON = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M15 9.2c-.6-1-1.7-1.5-3-1.5-1.7 0-3 .9-3 2.2 0 3 6 1.6 6 4.4 0 1.3-1.3 2.2-3 2.2-1.4 0-2.5-.6-3.1-1.6M12 6v1.7M12 16.5V18"/></svg>';
const BOLT_ICON = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linejoin="round"><path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/></svg>';

/** The pocket (design board F_Pocket): balance, take out, and recent activity. */
export function PocketScreen({ settings, rpId, activity, held, hasChannel, lastKnown, fan = false }: Props) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("locked");
  const [recovering, setRecovering] = useState(false);
  const [replaced, setReplaced] = useState<{ standing: "recovering" | "recovered"; activeElsewhere: boolean } | null>(null);
  // A recovery of an older pocket still running: offer to continue it beside this one.
  const [oldPocketReturning, setOldPocketReturning] = useState(false);
  useEffect(() => { void recoveryStatus().then((st) => setOldPocketReturning(st.recovering)); }, []);
  // Back from another of her pocket screens a moment ago: open straight away, no second passkey prompt (creator audit P2-13).
  useEffect(() => { if (recentKitKey()) void handleOpen(false); }, []);
  const [step, setStep] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Why a background duty (a split share) did not go through; shown, never swallowed. */
  const [dutyNote, setDutyNote] = useState<string | null>(null);
  const [balance, setBalance] = useState<DisplayedBalance | null>(null);
  const [balances, setBalances] = useState<PocketBalances | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const pocketRef = useRef<Pocket | null>(null);
  const kitKeyRef = useRef<CryptoKey | null>(null);
  const stopped = useRef(false);
  const serveLoop = useRef<Promise<void> | null>(null);
  const lastSpendable = useRef<string | null>(null);
  const funding = useWalletFunding(settings);
  // On testnet a pocket is always filled from the person's wallet; on the dev chain from the dev
  // funder unless they choose their (test) wallet.
  const [fromWallet, setFromWallet] = useState(!settings.devChain);
  // A wallet fills a new pocket; an existing one just opens. A closed one needs filling again.
  const needsFilling = phase === "closed" || hasChannel !== true;
  const [amount, setAmount] = useState(WALLET_CHOICES[1] as bigint);

  // While this screen is open the pocket keeps receiving: it signs, collects arriving payments
  // and keeps its pool of request hashes full (LLD §6.3).
  useEffect(() => () => { stopped.current = true; }, []);
  useReportAwayWhenGone("main", phase === "ready", serveLoop);
  useEffect(() => {
    if (phase !== "ready" || !pocketRef.current) return;
    const pocket = pocketRef.current;
    serveLoop.current = pocket.serve(() => stopped.current);
    // A failed read (the hub or Tsunagu briefly unreachable) is shown, not thrown every 3 s, and the
    // balance is marked as last known until a read succeeds again (dependency-failure QA, 9 Dec).
    const t = setInterval(() => {
      refresh(pocket).then(() => setUnreachable(false), () => setUnreachable(true));
    }, REFRESH_MS);
    // Duties only this pocket can do: give back held payments of orders that closed.
    const runDuties = async () => {
      const r = await fetch("/api/pocket/duties").catch(() => null);
      const j = (await r?.json().catch(() => null)) as { cancel?: Array<{ campaignId: string; paymentHash: string }>; payouts?: string[] } | null;
      for (const d of j?.cancel ?? []) {
        if (stopped.current) return;
        await pocket.cancelHold(d.paymentHash).catch(() => undefined);
        await fetch(`/api/campaigns/${d.campaignId}`).catch(() => undefined);
      }
      if (j?.cancel?.length) router.refresh();
      // Send collaborators their shares of split sales; one that can't go now is retried next time.
      for (const id of j?.payouts ?? []) {
        if (stopped.current) return;
        const start = await fetch(`/api/splits/payouts/${id}/start`, { method: "POST" }).catch(() => null);
        const p = (await start?.json().catch(() => null)) as { id?: string; invoice?: string; paymentHash?: string; price?: string; payAsset?: string; error?: string } | null;
        if (!start?.ok || !p?.invoice || !p.paymentHash || !p.price || !p.id) {
          // A share that can't start now (collaborator away, no room yet) is retried next time; say why.
          if (start && !start.ok && p?.error) setDutyNote(`A split share is waiting: ${p.error}`);
          continue;
        }
        // Pay from the channel in the sale's asset: a RUSD sale's share goes out in RUSD.
        const outcome = await payRequest(pocket, { invoice: p.invoice, paymentHash: p.paymentHash, price: p.price, payAsset: p.payAsset })
          .catch((e: unknown) => { setDutyNote(`A split share couldn't be sent this time. ${friendlyError(e, "The network didn't take it.")} It is tried again shortly.`); return null; });
        if (outcome === "Failed") setDutyNote("A split share couldn't be sent. It is tried again shortly.");
        else if (outcome === "Success") setDutyNote(null);
        await fetch(`/api/payment-requests/${p.id}`).catch(() => undefined);
      }
      // Seal unlock keys to the hashes the pool just gained, so fans can buy while she is away.
      if (kitKeyRef.current) await sealUnlockKeys(pocket, kitKeyRef.current).catch(() => undefined);
    };
    void runDuties();
    const d = setInterval(() => { void runDuties(); }, DUTIES_MS);
    // The pocket's own view can keep reading open after the hub force-closed it; the hub's record
    // says the truth, so it is asked too, less often than the balance (audit 09 P1-1).
    const c = setInterval(() => {
      void pocket.isClosed().then((closed) => { if (closed) setPhase((p) => (p === "ready" ? "closed" : p)); }, () => undefined);
    }, CLOSED_CHECK_MS);
    return () => { clearInterval(t); clearInterval(d); clearInterval(c); };
  }, [phase]);

  async function refresh(pocket: Pocket) {
    const all = await pocket.balances();
    const b = all.ckb && !all.ckb.closed ? all.ckb.balance : null;
    // The hub closed the pocket while this screen was open (a force close before a payment's
    // deadline, T-4/T-5): show where its money is, read from the chain, instead of a blank pocket.
    if (all.ckb?.closed) setPhase((p) => (p === "ready" ? "closed" : p));
    setBalance(b);
    setBalances(all);
    setChannelId(pocket.channelId);
    // New money arrived or left, in either asset: reload the activity list from the server.
    const spendable = [b?.spendable ?? 0n, ...all.tokens.map((t) => t.balance.spendable)].join(":");
    if (lastSpendable.current !== null && spendable !== lastSpendable.current) router.refresh();
    lastSpendable.current = spendable;
  }

  async function handleOpen(reopen: boolean) {
    setPhase("working"); setError(null);
    try {
      setStep("Unlocking your backup with your key…");
      // Reuse the key unlocked a moment ago on another of her pocket screens (never for opening a new one).
      const remembered = reopen ? null : recentKitKey();
      const kitKey = remembered ?? await unlockKitKey(rpId);
      // Only a fresh passkey check starts the window, so it never outlives that check's step-up grant (ADR-159).
      if (!remembered) rememberKitKey(kitKey);
      kitKeyRef.current = kitKey;
      setStep("Opening your pocket…");
      // No pocket on this device, but the account has one (or a recovery is under way): that pocket
      // lives on another phone. Offer recovery instead of failing to create a second one.
      const onDevice = reopen ? null : await getPocket(settings, kitKey, false);
      if (!reopen && !onDevice) {
        const status = await recoveryStatus();
        if (status.active || status.recovering) {
          setRecovering(status.recovering && !status.active);
          setPhase("elsewhere");
          return;
        }
      }
      // The pocket on this device was closed from another device with the backup (lost phone,
      // ADR-14) and this phone came back: say so plainly instead of failing on a pocket the
      // server no longer serves (QA area A, finding 5).
      if (onDevice) {
        const status = await recoveryStatus(onDevice.tenantId);
        if (status.device === "recovering" || status.device === "recovered") {
          setReplaced({ standing: status.device, activeElsewhere: status.active });
          setPhase("replaced");
          return;
        }
      }
      const pocket = await getPocket(settings, kitKey, true);
      if (!pocket) throw new PersonError("Could not open your pocket");
      const closed = pocket.channelId ? await pocket.isClosed() : false;
      if (closed && !reopen) {
        pocketRef.current = pocket;
        // The CKB pocket is closed, but its RUSD pocket may still be open: read both, so the screen
        // never says the money went back while RUSD is still here.
        await refresh(pocket).catch(() => undefined);
        setPhase("closed");
        return;
      }
      if (!pocket.channelId || closed) {
        const wallet = fromWallet ? await funding.source() : undefined;
        if (fromWallet && !wallet) throw new PersonError("Connect your CKB wallet first. It fills your pocket.");
        await openFunded(pocket, settings, wallet ? amount : DEV_FUNDING, setStep, wallet);
      }
      await pocket.fillHashPool();
      pocketRef.current = pocket;
      await refresh(pocket);
      setPhase("ready");
    } catch (e) {
      setError(friendlyError(e));
      setPhase("error");
    }
  }

  const ready = phase === "ready" && balance;
  // Token pockets still open beside a closed CKB pocket, by name (RUSD, wBTC).
  const openTokens = (balances?.tokens ?? []).filter((t) => !t.closed).map((t) => t.asset.name);
  // RUSD and Lightning: compact rows under the everyday actions until they hold money (P1 #5).
  const rusd = rusdAsset(settings);
  const wbtc = wbtcAsset(settings);
  const rusdHeld = tokenBalanceOf(balances, rusd);
  const wbtcHeld = tokenBalanceOf(balances, wbtc);
  const extraLine = (h: typeof rusdHeld, asset: "rusd" | "wbtc", idle: string) =>
    h?.ready ? `${formatAmount(h.balance.spendable, asset)} ready to spend` : h && !h.closed ? "Opening on the network…" : idle;
  // Before the pocket is opened: the last balance the hub saw, so a creator who was just paid sees a number (P1 #4).
  const lastCkb = lastKnown?.ckb ? BigInt(lastKnown.ckb.spendable) : null;
  const lastHeld = lastKnown?.ckb ? BigInt(lastKnown.ckb.held) : 0n;
  const lastTokens = [lastKnown?.rusd && BigInt(lastKnown.rusd.spendable) > 0n ? formatAmount(BigInt(lastKnown.rusd.spendable), "rusd") : null,
    lastKnown?.wbtc && BigInt(lastKnown.wbtc.spendable) > 0n ? formatAmount(BigInt(lastKnown.wbtc.spendable), "wbtc") : null].filter(Boolean);
  return (
    <div className="phone pocket-page">
      <header className="pocket-scene" style={tileVar("/art/boardfpocket-1.svg")}>
        <img src="/art/boardfpocket-1.svg" alt="" />
        <img src="/art/boardfpocket-2.svg" alt="" />
        <Link href="/home" aria-label="Back home" className="round-btn press top-left"><Svg svg={POCKET[0]} /></Link>
        <span lang="ja" aria-hidden="true" className="tate-tag display">お財布</span>
      </header>
      <main className="pocket-body">
        {ready ? (
          <>
            <div className="pocket-total" data-testid="balance" data-channel-id={channelId ?? undefined}>
              <h1><span className="kicker">Your Tsunagu pocket</span><span className="display" title={`Exactly ${formatCkb(balance.spendable)} CKB`} data-shannons={balance.spendable.toString()}>{formatBalance(balance.spendable, "ckb")}</span><LocalPrice shannons={balance.spendable} /></h1>
              <span className="sub">{unreachable ? "last known" : "ready to spend"}</span>
            </div>
            {unreachable && <p className="hint" role="status" data-testid="pocket-unreachable">Tsunagu can&apos;t reach your pocket right now, so this is the last amount it saw. Your money is safe; payments wait until it&apos;s back.</p>}
            {(balance.held > 0n || balance.onTheWay > 0n) && (
              <div className="held-row">
                <span className="dot"><Svg svg={POCKET[1]} /></span>
                <span className="grow">
                  {balance.held > 0n && <strong data-testid="pocket-held">{HELD_LABEL}: {formatBalance(balance.held, "ckb")}</strong>}
                  {balance.held > 0n && <span className="sub">Fans&apos; money for your orders and questions, on top of the {formatBalance(balance.spendable, "ckb")} above. It becomes yours as each one finishes.</span>}
                  {balance.onTheWay > 0n && <span className="sub">On its way: {formatBalance(balance.onTheWay, "ckb")}</span>}
                </span>
              </div>
            )}
            {held.count > 0 && (
              <Link href="/pocket/held" className="held-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="held-link">
                <span className="dot"><Svg svg={POCKET[1]} /></span>
                <span className="grow"><strong>Held {formatTotals(totalsFromStrings(held.totals))} in {held.count} {held.count === 1 ? "thing" : "things"}</strong><span className="sub">Not sent yet. Each goes back if its condition isn&apos;t met.</span></span>
                <Svg svg={POCKET[2]} />
              </Link>
            )}
            <div className="pocket-actions">
              <Link href="/pocket/add" className="pocket-action press" style={{ background: "var(--yuzu)" }}><Svg svg={POCKET[3]} />Add money</Link>
              <Link href="/pocket/out" className="pocket-action press"><Svg svg={POCKET[4]} />Take money out</Link>
            </div>
            <div className="pocket-status">
              <span className="pill ok">{fan ? "Ready to pay" : "Open to receive"}</span>
              <BackupStatus refreshKey={balance.spendable.toString()} />
            </div>
            {rusd && pocketRef.current && (
              <PocketExtra id="rusd" title="Hold dollars too" line={extraLine(rusdHeld, "rusd", "RUSD, a dollar stablecoin, beside your CKB")}
                icon={<Svg svg={RUSD_ICON} />} tint="var(--matcha-light)" holding={Boolean(rusdHeld && !rusdHeld.closed)}>
                <RusdPanel pocket={pocketRef.current} settings={settings} balances={balances}
                  wallet={async () => (fromWallet ? funding.source() : undefined)}
                  approval={funding.approval ? <WalletPanel funding={funding} settings={settings} /> : null}
                  onChanged={() => { if (pocketRef.current) void refresh(pocketRef.current); router.refresh(); }} />
              </PocketExtra>
            )}
            {wbtc && pocketRef.current && (!fan || (wbtcHeld && !wbtcHeld.closed)) && (
              <PocketExtra id="lightning" title="Take Bitcoin payments" line={extraLine(wbtcHeld, "wbtc", "Fans pay from any Lightning wallet")}
                icon={<Svg svg={BOLT_ICON} />} tint="var(--yuzu-light)" holding={Boolean(wbtcHeld && !wbtcHeld.closed)}>
                <BitcoinPanel pocket={pocketRef.current} settings={settings} balances={balances}
                  wallet={async () => (fromWallet ? funding.source() : undefined)}
                  approval={funding.approval ? <WalletPanel funding={funding} settings={settings} /> : null}
                  onChanged={() => { if (pocketRef.current) void refresh(pocketRef.current); router.refresh(); }} />
              </PocketExtra>
            )}
          </>
        ) : phase === "elsewhere" ? (
          // A new pocket filled from a wallet needs the amount and the wallet first: show that step
          // (the closed-pocket screen) rather than opening straight away. The dev funder needs neither.
          <RecoverPocket settings={settings} rpId={rpId} resume={recovering} onNewPocket={() => (fromWallet ? setPhase("closed") : void handleOpen(true))} />
        ) : phase === "replaced" && replaced ? (
          <div className="card" data-testid="pocket-replaced" data-standing={replaced.standing}>
            <span className="label">This pocket was closed from another device</span>
            <p className="lead">
              {replaced.standing === "recovering"
                ? "Your backup was used on another device to close it (“I lost that phone”). Its money is on its way back to your wallet; that device shows when it arrives."
                : "Your backup was used on another device to close it (“I lost that phone”). Its money went back to your wallet."}
            </p>
            <p className="sub" style={{ margin: 0 }}>
              {replaced.activeElsewhere
                ? "Your pocket now lives on that other device: use Tsunagu there. Nothing more happens on this phone."
                : "Nothing more happens on this phone. Set up your new pocket on the device you recovered it on."}
            </p>
          </div>
        ) : phase === "closed" ? (
          <>
            {openTokens.length > 0 ? (
              <div className="card" data-testid="pocket-closed">
                <span className="label">Your CKB pocket is closed</span>
                <p className="lead">Your {openTokens.join(" and ")} {openTokens.length > 1 ? "are" : "is"} still here: take {openTokens.length > 1 ? "them" : "it"} out below, or set up a new pocket to keep using {openTokens.length > 1 ? "them" : "it"}. Where the CKB is, read from the network:</p>
              </div>
            ) : (
              <div className="card" data-testid="pocket-closed">
                <span className="label">This pocket is closed</span>
                <p className="lead">Set up a new pocket to pay or receive again. Where its money is, read from the network:</p>
              </div>
            )}
            {pocketRef.current && <ClosureStatus pocket={pocketRef.current} chain={settings.network} />}
            {settings.rusd && pocketRef.current && openTokens.includes("RUSD") && (
              <RusdPanel pocket={pocketRef.current} settings={settings} balances={balances}
                wallet={async () => (fromWallet ? funding.source() : undefined)}
                approval={null}
                onChanged={() => { if (pocketRef.current) void refresh(pocketRef.current); router.refresh(); }} />
            )}
            {pocketRef.current && openTokens.includes("wBTC") && (
              <BitcoinPanel pocket={pocketRef.current} settings={settings} balances={balances}
                wallet={async () => (fromWallet ? funding.source() : undefined)}
                approval={null}
                onChanged={() => { if (pocketRef.current) void refresh(pocketRef.current); router.refresh(); }} />
            )}
          </>
        ) : lastCkb !== null && !needsFilling ? (
          <>
            <div className="pocket-total last-known" data-testid="last-known" data-shannons={lastCkb.toString()}>
              <h1><span className="kicker">Last known balance</span><span className="display">{formatBalance(lastCkb, "ckb")}</span><LocalPrice shannons={lastCkb} /></h1>
              <span className="sub">Open to spend or receive</span>
            </div>
            {(lastTokens.length > 0 || lastHeld > 0n) && (
              <p className="sub" style={{ margin: "-4px 0 0" }} data-testid="last-known-more">
                {lastTokens.length > 0 && <>Also {lastTokens.join(" and ")}. </>}
                {/* In a sentence, so nobody wonders whether held money is inside the balance (creator audit P2-14). */}
                {lastHeld > 0n && <>{formatBalance(lastHeld, "ckb")} more is held for your orders and questions, on top of this: it becomes yours as each one finishes.</>}
              </p>
            )}
          </>
        ) : (
          <div className="card">
            <span className="label">Your money stays yours</span>
            <p className="lead">Only your key can move it. Unlock with the same face, fingerprint or screen lock you signed in with.</p>
          </div>
        )}
        {!ready && phase !== "elsewhere" && phase !== "replaced" && fromWallet && needsFilling && (phase !== "working" || funding.approval) && (
          <>
            {phase !== "working" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span id="fill-label" style={{ fontSize: 13, fontWeight: 900, paddingLeft: 4 }}>Fill your pocket with</span>
                <div role="group" aria-labelledby="fill-label" className="amount-grid three">
                  {WALLET_CHOICES.map((c) => (
                    <button key={c.toString()} type="button" aria-pressed={c === amount} className="amount press" onClick={() => setAmount(c)}>{formatCkb(c)} CKB</button>
                  ))}
                </div>
              </div>
            )}
            {phase !== "working" && (
              <p className="sub" data-testid="fill-spendable" style={{ margin: 0 }}>
                You can spend about {formatCkb(amount - EXPECTED_RESERVE)} CKB. About {formatCkb(EXPECTED_RESERVE)} CKB stays set aside while your pocket is open, for its place on the chain, and comes back to your wallet when you close it.
              </p>
            )}
            <WalletPanel funding={funding} settings={settings} amount={amount} />
          </>
        )}
        {phase === "working" && <p className="lead" role="status" aria-live="polite">{step}</p>}
        {dutyNote && phase === "ready" && <p className="hint" role="status" aria-live="polite" data-testid="duty-note">{dutyNote}</p>}
        {error && <div className="alert" role="alert">{error}</div>}
        {!ready && phase !== "elsewhere" && phase !== "replaced" && (
          <button type="button" className="btn" onClick={() => handleOpen(phase === "closed")} disabled={phase === "working" || (fromWallet && needsFilling && hasChannel === false && (!funding.wallet || funding.wallet.balance < amount))}>
            {phase === "working" ? "Working…" : phase === "closed" ? "Set up a new pocket" : "Open my pocket"}
          </button>
        )}
        {!ready && phase === "locked" && lastCkb !== null && !needsFilling && (
          <p className="hint">Only your key can move it: unlock with the face, fingerprint or screen lock you signed in with.</p>
        )}
        {!ready && phase !== "elsewhere" && phase !== "replaced" && settings.devChain && needsFilling && phase !== "working" && (
          <button type="button" className="link-btn quiet-switch" onClick={() => setFromWallet((w) => !w)}>
            {fromWallet ? "Use the development funder instead" : "Fill it from a CKB wallet instead"}
          </button>
        )}
        <section className="activity" aria-labelledby="activity-title">
          <div className="kv"><h2 id="activity-title">Recent activity</h2><Link href="/activity" className="see-all" data-testid="all-activity-link">See all</Link></div>
          {activity.length === 0 ? (
            <p className="sub">Payments you send and receive show up here.</p>
          ) : (
            <ul>
              {activity.map((a) => (
                <li key={a.id}>
                  <span className="dot" style={{ background: BigInt(a.amount) >= 0n ? "var(--matcha-light)" : "var(--sakura-light)" }}>
                    <Svg svg={BigInt(a.amount) >= 0n ? (POCKET[9] as string) : (POCKET[8] as string)} />
                  </span>
                  <span className="grow">
                    {a.receipt ? <Link href={`/r/${a.receipt}`} className="row-title">{a.title}</Link> : <span className="row-title">{a.title}</span>}
                    <span className="sub">{a.detail} · <LocalTime iso={new Date(a.at).toISOString()} style="date" /></span>
                  </span>
                  <span className="act-right">
                    <span className="display act-amount">{signed(a.amount, a.asset, a.status)}</span>
                    <span className={`stamp ${a.status}`}>{STAMP[a.status]}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {/* What was bought and every payment, whether or not the pocket is open on this device (built by the features work). */}
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
          <Link href="/purchases" className="see-all" data-testid="purchases-link">My purchases</Link>
          <Link href="/activity" className="see-all" data-testid="activity-link">All my activity</Link>
        </div>
        {/* After the money and its activity: the rest of the pocket (visual audit P1 #5). */}
        {ready && (
          <>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
              <Link href="/clubs" className="see-all" data-testid="my-clubs-link">My clubs and renewals</Link>
              <Link href="/settle" className="see-all" data-testid="settle-link">Settle up with friends</Link>
            </div>
            <CurrencyPicker />
            {/* A creator turns notifications on from Home and Settings; the pocket offers it to fans, who have neither. */}
            {fan && <NotifyCard />}
            {oldPocketReturning && <RecoverPocket settings={settings} rpId={rpId} resume />}
          </>
        )}
      </main>
    </div>
  );
}
