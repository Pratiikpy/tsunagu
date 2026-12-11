"use client";

import { formatCkb } from "@tsunagu/core";
import type { DisplayedBalance, Pocket } from "@tsunagu/pocket";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { friendlyError, getPocket, openFunded, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { useWalletFunding, WalletPanel } from "../_ui/WalletFunding";
import { sealUnlockKeys } from "@/lib/unlock-client";
import { PersonError } from "@/lib/person-error";
import { useReportAwayWhenGone } from "@/lib/pocket-presence";
import { EditHeader } from "../_ui/Scene";
import { HELPER_RECEIVES, HOLDS_STAY_ON_PHONE } from "@/lib/away-copy";

const DEV_FUNDING = 300n * 100_000_000n;
/** The helper's pocket filled from the person's wallet: 100 CKB reserve plus a little. */
/** 250 CKB: above the 200 CKB the hub needs to open a pocket (100 set aside + its 100 minimum). */
const HELPER_WALLET_FUNDING = 250n * 100_000_000n;
const SEAL_MS = 30_000;
const BALANCE_MS = 5_000;

type Props = { hasMain: boolean; hasHelper: boolean; settings: PocketSettings; rpId: string };

/**
 * Runs the helper pocket for as long as this page is open: it signs incoming payments, keeps its
 * payment slots topped up and sealed for unlocks and chapters, and keeps the screen awake.
 */
export function HelperScreen({ hasMain, hasHelper, settings, rpId }: Props) {
  const [phase, setPhase] = useState<"idle" | "working" | "on" | "error">("idle");
  const [step, setStep] = useState("");
  const funding = useWalletFunding(settings);
  const [error, setError] = useState<string | null>(null);
  const [balance, setBalance] = useState<DisplayedBalance | null>(null);
  const [since, setSince] = useState<number | null>(null);
  const [startBalance, setStartBalance] = useState<bigint | null>(null);
  const pocket = useRef<Pocket | null>(null);
  const kit = useRef<CryptoKey | null>(null);
  const stopped = useRef(false);
  const serveLoop = useRef<Promise<void> | null>(null);

  useEffect(() => () => { stopped.current = true; }, []);
  useReportAwayWhenGone("helper", phase === "on", serveLoop);
  useEffect(() => {
    if (phase !== "on" || !pocket.current || !kit.current) return;
    const p = pocket.current;
    const k = kit.current;
    serveLoop.current = p.serve(() => stopped.current);
    let lock: WakeLockSentinel | null = null;
    void navigator.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => undefined);
    const refresh = async () => {
      const b = await p.balance().catch(() => null);
      setBalance(b);
      if (b) setStartBalance((s) => s ?? b.spendable);
    };
    const seal = () => sealUnlockKeys(p, k, "helper").catch(() => undefined);
    void refresh(); void seal();
    const t = setInterval(() => void refresh(), BALANCE_MS);
    const u = setInterval(() => void seal(), SEAL_MS);
    return () => { clearInterval(t); clearInterval(u); void lock?.release().catch(() => undefined); };
  }, [phase]);

  async function handleStart() {
    setPhase("working"); setError(null);
    try {
      setStep("Unlocking your key…");
      kit.current = await unlockKitKey(rpId);
      setStep(hasHelper ? "Opening the helper…" : "Setting up the helper on this computer…");
      const p = await getPocket(settings, kit.current, true, "helper");
      if (!p) throw new PersonError("The helper couldn't open");
      if (!p.channelId || (await p.isClosed())) {
        // Off the dev chain the helper's channel is filled from the person's wallet: it only
        // receives, so the smallest pocket will do (most of it is the reserve, returned on close).
        const wallet = settings.devChain ? undefined : await funding.source();
        if (!settings.devChain && !wallet) throw new PersonError("Connect your CKB wallet first. It sets up the helper's pocket.");
        await openFunded(p, settings, wallet ? HELPER_WALLET_FUNDING : DEV_FUNDING, setStep, wallet);
      }
      await p.fillHashPool();
      pocket.current = p;
      setSince(Date.now());
      setPhase("on");
    } catch (e) {
      setError(friendlyError(e, "The helper didn't start. Please try again."));
      setPhase("error");
    }
  }

  return (
    <div className="phone">
      <EditHeader beside art="/art/c_devices-1.svg" bg="var(--fuji-light)" back={{ href: "/home", label: "Back to My page" }} title="Keep paid while away" jp="おてつだい" />
      <main className="pocket-body" style={{ gap: 14, borderTop: 0 }} data-testid="helper" data-phase={phase}>
        <p className="lead" style={{ margin: 0 }}>Get paid while your phone is off. Leave a computer on with this page open, and fans and apps can buy from you at any hour.</p>
        {!hasMain && <div className="alert" role="alert">Set up your pocket on your phone first; the helper works beside it.</div>}
        {phase === "on" ? (
          <div className="card" style={{ gap: 6 }} data-testid="helper-on">
            <span className="pill ok" style={{ alignSelf: "flex-start" }}>Helper on · receiving</span>
            <div className="kv"><span>Received since it came on</span><strong className="display" style={{ fontSize: 20 }} data-testid="helper-received">{balance && startBalance !== null ? `${formatCkb(balance.spendable - startBalance)} CKB` : "…"}</strong></div>
            <div className="kv"><span>In the helper&apos;s pocket</span><strong data-testid="helper-balance" data-channel-id={pocket.current?.channelId ?? ""}>{balance ? `${formatCkb(balance.spendable)} CKB` : "…"}</strong></div>
            <span className="sub">Keep this page open; the screen stays awake. On since {since ? new Date(since).toLocaleTimeString() : ""}.</span>
            <Link href="/pocket/out?from=helper" className="see-all">Take the helper&apos;s money out to your wallet</Link>
          </div>
        ) : (
          <>
            <div className="card" style={{ gap: 6 }}>
              <strong>How it works</strong>
              <span className="sub">This computer gets a small helper pocket of its own, unlocked with your passkey. It only receives: your phone&apos;s pocket stays yours.</span>
              <span className="sub">When your phone is open, sales go to it as usual. While it is away, the helper takes {HELPER_RECEIVES}, so none of them waits or goes back. Unlocks and chapters you sell open for buyers here too.</span>
              <span className="sub">{HOLDS_STAY_ON_PHONE}</span>
            </div>
            {!settings.devChain && (phase !== "working" || funding.approval) && <WalletPanel funding={funding} settings={settings} amount={HELPER_WALLET_FUNDING} />}
            {phase === "working" && <p className="hint" role="status" aria-live="polite">{step}</p>}
            {error && <div className="alert" role="alert">{error}</div>}
            <button type="button" className="btn" disabled={!hasMain || phase === "working" || (!settings.devChain && !funding.wallet)} onClick={() => void handleStart()}>{hasHelper ? "Turn the helper on" : "Set up on this computer"}</button>
          </>
        )}
      </main>
    </div>
  );
}
