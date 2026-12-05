"use client";

import { formatCkb } from "@tsunagu/core";
import type { DisplayedBalance, Pocket } from "@tsunagu/pocket";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { getPocket, openFunded, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { sealUnlockKeys } from "@/lib/unlock-client";
import { ICONS as POCKET } from "../_boards/F_Pocket";
import { Svg } from "../_ui/Svg";
import type { ActivityRow } from "./activity";
import { CurrencyPicker, LocalPrice } from "../_ui/LocalPrice";

type Phase = "locked" | "working" | "ready" | "closed" | "error";

const DEV_FUNDING = 50_000_000_000n;
const REFRESH_MS = 3000;
const DUTIES_MS = 30_000;
const STAMP: Record<ActivityRow["status"], string> = { paid: "Paid", held: "Held", waiting: "Waiting", refunded: "Returned", failed: "Failed" };
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

function signed(amount: string): string {
  const n = BigInt(amount);
  return n >= 0n ? `+${formatCkb(n)} CKB` : `${formatCkb(-n)} CKB`;
}

type Props = { settings: PocketSettings; rpId: string; activity: ActivityRow[]; held: { count: number; total: string } };

/** The pocket (design board F_Pocket): balance, take out, and recent activity. */
export function PocketScreen({ settings, rpId, activity, held }: Props) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("locked");
  const [step, setStep] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [balance, setBalance] = useState<DisplayedBalance | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const pocketRef = useRef<Pocket | null>(null);
  const kitKeyRef = useRef<CryptoKey | null>(null);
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
        const p = (await start?.json().catch(() => null)) as { id?: string; invoice?: string; paymentHash?: string; price?: string } | null;
        if (!start?.ok || !p?.invoice || !p.paymentHash || !p.price || !p.id) continue;
        await pocket.pay(p.invoice, p.paymentHash, BigInt(p.price)).catch(() => undefined);
        await fetch(`/api/payment-requests/${p.id}`).catch(() => undefined);
      }
      // Seal unlock keys to the hashes the pool just gained, so fans can buy while she is away.
      if (kitKeyRef.current) await sealUnlockKeys(pocket, kitKeyRef.current).catch(() => undefined);
    };
    void runDuties();
    const d = setInterval(() => { void runDuties(); }, DUTIES_MS);
    return () => { clearInterval(t); clearInterval(d); };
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
      kitKeyRef.current = kitKey;
      setStep("Opening your pocket…");
      const pocket = await getPocket(settings, kitKey, true);
      if (!pocket) throw new Error("Could not open your pocket");
      const closed = pocket.channelId ? await pocket.isClosed() : false;
      if (closed && !reopen) {
        pocketRef.current = pocket;
        setPhase("closed");
        return;
      }
      if (!pocket.channelId || closed) await openFunded(pocket, settings, DEV_FUNDING, setStep);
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
              <h1><span className="kicker">Your Tsunagu pocket</span><span className="display">{formatCkb(balance.spendable)} CKB</span><LocalPrice shannons={balance.spendable} /></h1>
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
            {held.count > 0 && (
              <Link href="/pocket/held" className="held-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="held-link">
                <span className="dot"><Svg svg={POCKET[1]} /></span>
                <span className="grow"><strong>Held {formatCkb(BigInt(held.total))} CKB in {held.count} {held.count === 1 ? "thing" : "things"}</strong><span className="sub">Not sent yet. Each comes back by itself if its condition isn&apos;t met.</span></span>
                <Svg svg={POCKET[2]} />
              </Link>
            )}
            <span className="pill ok" style={{ alignSelf: "flex-start" }}>Open to receive</span>
            <div className="pocket-actions">
              <Link href="/pocket/add" className="pocket-action press" style={{ background: "var(--yuzu)" }}><Svg svg={POCKET[3]} />Add money</Link>
              <Link href="/pocket/out" className="pocket-action press"><Svg svg={POCKET[4]} />Take money out</Link>
            </div>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
              <Link href="/clubs" className="see-all" data-testid="my-clubs-link">My clubs and renewals</Link>
              <Link href="/settle" className="see-all" data-testid="settle-link">Settle up with friends</Link>
            </div>
            <CurrencyPicker />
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
