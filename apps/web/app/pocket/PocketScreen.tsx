"use client";

import { formatCkb } from "@tsunagu/core";
import type { DisplayedBalance, Pocket } from "@tsunagu/pocket";
import { useEffect, useRef, useState } from "react";
import { devFundingInfo, devSignFunding, getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";

type Phase = "locked" | "working" | "ready" | "error";

export function PocketScreen({ settings, rpId }: { settings: PocketSettings; rpId: string }) {
  const [phase, setPhase] = useState<Phase>("locked");
  const [step, setStep] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [balance, setBalance] = useState<DisplayedBalance | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const pocketRef = useRef<Pocket | null>(null);
  const stopped = useRef(false);

  // While this screen is open the pocket keeps receiving: it signs, collects arriving payments
  // and keeps its pool of request hashes full (LLD §6.3).
  useEffect(() => () => { stopped.current = true; }, []);
  useEffect(() => {
    if (phase !== "ready" || !pocketRef.current) return;
    const pocket = pocketRef.current;
    void pocket.serve(() => stopped.current);
    const t = setInterval(() => { void refresh(pocket); }, 3000);
    return () => clearInterval(t);
  }, [phase]);

  async function refresh(pocket: Pocket) {
    setBalance(await pocket.balance());
    setChannelId(pocket.channelId);
  }

  async function open() {
    setPhase("working"); setError(null);
    try {
      setStep("Unlocking your backup with your key…");
      const kitKey = await unlockKitKey(rpId);
      setStep("Opening your pocket…");
      const pocket = await getPocket(settings, kitKey, true);
      if (!pocket) throw new Error("Could not open your pocket");
      if (!pocket.channelId) {
        if (!settings.devChain) throw new Error("Adding money needs your CKB wallet, which is coming next.");
        setStep("Setting up your pocket on the network…");
        const { fundingLockScript } = await devFundingInfo();
        await pocket.openChannel({ fundingShannons: 50_000_000_000n, shutdownScript: fundingLockScript, fundingLockScript, sign: devSignFunding });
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

  return (
    <div className="phone">
      <main className="body">
        <h1 className="title">Your pocket</h1>
        {phase === "ready" && balance ? (
          <div className="card" data-testid="balance" data-channel-id={channelId ?? undefined}>
            <span className="label">Ready to spend</span>
            <span className="display" style={{ fontSize: 30 }}>{formatCkb(balance.spendable)} CKB</span>
            {balance.held > 0n && <span className="lead">Waiting for you: {formatCkb(balance.held)} CKB</span>}
            {balance.onTheWay > 0n && <span className="lead">On its way: {formatCkb(balance.onTheWay)} CKB</span>}
            <span className="pill ok" style={{ alignSelf: "flex-start" }}>Open to receive</span>
          </div>
        ) : (
          <div className="card">
            <span className="label">Your money stays yours</span>
            <p className="lead">Only your key can move it. Unlock with the same face, fingerprint or screen lock you signed in with.</p>
          </div>
        )}
        {phase === "working" && <p className="lead" role="status" aria-live="polite">{step}</p>}
        {error && <div className="alert" role="alert">{error}</div>}
        {phase !== "ready" && (
          <button type="button" className="btn" onClick={open} disabled={phase === "working"}>
            {phase === "working" ? "Working…" : "Open my pocket"}
          </button>
        )}
      </main>
    </div>
  );
}
