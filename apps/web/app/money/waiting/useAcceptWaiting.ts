"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { friendlyError, getPocket, requestStatus, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";

export type AcceptPhase = "idle" | "opening" | "accepting" | "done" | "slow" | "error";
/** What became of one waiting payment once her pocket was open: it landed, or it had already gone back. */
export type Outcome = "landed" | "back";

const POLL_MS = 3000;
/** How long the screen waits for every payment to land before saying some are slow. */
const LIMIT_MS = 180_000;
const LANDED = new Set(["paid", "held"]);
const BACK = new Set(["refunded", "expired", "failed"]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Accept money waiting at the hub (C_Accept): one passkey touch opens this device's pocket, which
 * wakes on the hub and signs each waiting payment in. Every outcome is read back from the server's
 * hub read, never assumed. The pocket keeps receiving while the screen stays open.
 */
export function useAcceptWaiting(ids: readonly string[], settings: PocketSettings, rpId: string) {
  const router = useRouter();
  const [phase, setPhase] = useState<AcceptPhase>("idle");
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [error, setError] = useState<string | null>(null);
  const stopped = useRef(false);
  useEffect(() => () => { stopped.current = true; }, []);

  async function accept() {
    setError(null);
    setPhase("opening");
    try {
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) {
        setPhase("error");
        setError("Your pocket isn't open on this device. Open it from Pocket: that accepts everything waiting too.");
        return;
      }
      setPhase("accepting");
      void pocket.serve(() => stopped.current);
      const pending = new Set(ids);
      const until = Date.now() + LIMIT_MS;
      while (!stopped.current && pending.size > 0 && Date.now() < until) {
        await sleep(POLL_MS);
        for (const id of [...pending]) {
          const s = await requestStatus(id).catch(() => null);
          const outcome: Outcome | null = s && LANDED.has(s.status) ? "landed" : s && BACK.has(s.status) ? "back" : null;
          if (!outcome) continue;
          pending.delete(id);
          setOutcomes((prev) => ({ ...prev, [id]: outcome }));
        }
      }
      if (stopped.current) return;
      setPhase(pending.size === 0 ? "done" : "slow");
      router.refresh();
    } catch (e) {
      setPhase("error");
      setError(friendlyError(e, "Your pocket couldn't open. Nothing was lost: the money keeps waiting until its time runs out. Try again."));
    }
  }

  return { phase, outcomes, error, accept };
}
