"use client";

import { formatCkb } from "@tsunagu/core";
import type { DisplayedBalance, Pocket } from "@tsunagu/pocket";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { devFundingInfo, devSignFunding, getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { ICONS as POCKET } from "../_boards/F_Pocket";
import { Svg } from "../_ui/Svg";
import type { ActivityRow } from "./activity";

type Phase = "locked" | "working" | "ready" | "closed" | "error";

const DEV_FUNDING = 50_000_000_000n;
const REFRESH_MS = 3000;
const STAMP: Record<ActivityRow["status"], string> = { paid: "Paid", held: "Held", waiting: "Waiting", refunded: "Returned", failed: "Failed" };
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

function signed(amount: string): string {
  const n = BigInt(amount);
  return n >= 0n ? `+${formatCkb(n)} CKB` : `${formatCkb(-n)} CKB`;
}

type Props = { settings: PocketSettings; rpId: string; activity: ActivityRow[] };

/** The pocket (design board F_Pocket): balance, take out, and recent activity. */
export function PocketScreen({ settings, rpId, activity }: Props) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("locked");
  const [step, setStep] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [balance, setBalance] = useState<DisplayedBalance | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const pocketRef = useRef<Pocket | null>(null);
  const stopped = useRef(false);
  const lastSpendable = useRef<bigint | null>(null);

  // While this screen is open the pocket keeps receiving: it signs, collects arriving payments
  // and keeps its pool of request hashes full (LLD §6.3).
  useEffect(() => () => { stopped.current = true; }, []);
  useEffect(() => {
    if (phase !== "ready" || !pocketRef.current) return;
    const pocket = pocketRef.current;
    void pocket.serve(() => stopped.current);
    const t = setInterval(() => { void refresh(pocket); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [phase]);

  async function refresh(pocket: Pocket) {
    const b = await pocket.balance();
    setBalance(b);
    setChannelId(pocket.channelId);
    // New money arrived or left: reload the activity list from the server.
    if (b && lastSpendable.current !== null && b.spendable !== lastSpendable.current) router.refresh();
    lastSpendable.current = b?.spendable ?? null;
  }

  async function handleOpen(reopen: boolean) {
    setPhase("working"); setError(null);
    try {
      setStep("Unlocking your backup with your key…");
      const kitKey = await unlockKitKey(rpId);
      setStep("Opening your pocket…");
      const pocket = await getPocket(settings, kitKey, true);
      if (!pocket) throw new Error("Could not open your pocket");
      const closed = pocket.channelId ? await pocket.isClosed() : false;
      if (closed && !reopen) {
        pocketRef.current = pocket;
        setPhase("closed");
        return;
      }
      if (!pocket.channelId || closed) {
        if (!settings.devChain) throw new Error("Adding money needs your CKB wallet, which is coming next.");
        setStep("Setting up your pocket on the network…");
        const { fundingLockScript } = await devFundingInfo();
        await pocket.openChannel({ fundingShannons: DEV_FUNDING, shutdownScript: fundingLockScript, fundingLockScript, sign: devSignFunding });
        setStep("Waiting for the network to confirm…");
        await pocket.settle(async () => (await pocket.channel())?.state?.state_name === "ChannelReady", 180_000);
      }
      await pocket.fillHashPool(10);
      pocketRef.current = pocket;
      await refresh(pocket);
      setPhase("ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setPhase("error");
    }
  }

  const ready = phase === "ready" && balance;
  return (
    <div className="phone pocket-page">
      <header className="pocket-scene">
        <img src="/art/boardfpocket-1.svg" alt="" />
        <img src="/art/boardfpocket-2.svg" alt="" />
        <Link href="/home" aria-label="Back home" className="round-btn press top-left"><Svg svg={POCKET[0]} /></Link>
        <span lang="ja" aria-hidden="true" className="tate-tag display">お財布</span>
      </header>
      <main className="pocket-body">
        {ready ? (
          <>
            <div className="pocket-total" data-testid="balance" data-channel-id={channelId ?? undefined}>
              <h1><span className="kicker">Your Tsunagu pocket</span><span className="display">{formatCkb(balance.spendable)} CKB</span></h1>
              <span className="sub">ready to spend</span>
            </div>
            {(balance.held > 0n || balance.onTheWay > 0n) && (
              <div className="held-row">
                <span className="dot"><Svg svg={POCKET[1]} /></span>
                <span className="grow">
                  {balance.held > 0n && <strong>Waiting for you: {formatCkb(balance.held)} CKB</strong>}
                  {balance.onTheWay > 0n && <span className="sub">On its way: {formatCkb(balance.onTheWay)} CKB</span>}
                </span>
              </div>
            )}
            <span className="pill ok" style={{ alignSelf: "flex-start" }}>Open to receive</span>
            <div className="pocket-actions">
              <Link href="/pocket/out" className="pocket-action press" style={{ gridColumn: "1 / -1" }}><Svg svg={POCKET[4]} />Take money out</Link>
            </div>
          </>
        ) : phase === "closed" ? (
          <div className="card" data-testid="pocket-closed">
            <span className="label">This pocket is closed</span>
            <p className="lead">Its money went back to your wallet. Set up a new pocket to pay or receive again.</p>
          </div>
        ) : (
          <div className="card">
            <span className="label">Your money stays yours</span>
            <p className="lead">Only your key can move it. Unlock with the same face, fingerprint or screen lock you signed in with.</p>
          </div>
        )}
        {phase === "working" && <p className="lead" role="status" aria-live="polite">{step}</p>}
        {error && <div className="alert" role="alert">{error}</div>}
        {!ready && (
          <button type="button" className="btn" onClick={() => handleOpen(phase === "closed")} disabled={phase === "working"}>
            {phase === "working" ? "Working…" : phase === "closed" ? "Set up a new pocket" : "Open my pocket"}
          </button>
        )}
        <section className="activity" aria-labelledby="activity-title">
          <h2 id="activity-title">Recent activity</h2>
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
                    <span className="sub">{a.detail} · {DAY.format(new Date(a.at))}</span>
                  </span>
                  <span className="display act-amount">{signed(a.amount)}</span>
                  <span className={`stamp ${a.status}`}>{STAMP[a.status]}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
