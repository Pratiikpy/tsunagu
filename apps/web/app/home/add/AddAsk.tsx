"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { Svg } from "../../_ui/Svg";
import { friendlyError, PersonError } from "@/lib/person-error";

/**
 * Creates a draft reply-or-refund block. Each question's money is held with the creator's pledge
 * key, which only her pocket on this device can make, so the pocket is unlocked first.
 */
export function AddAsk({ icon, plus, settings, rpId }: { icon: string; plus: string; settings: PocketSettings; rpId: string }) {
  const router = useRouter();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function handleAdd() {
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new PersonError("Set up your pocket first: that is where question money is held.");
      const creatorPledgeKey = await pocket.pledgePublicKey();
      setStep("Adding…");
      const r = await fetch("/api/blocks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "ask", creatorPledgeKey }) });
      const j = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!r.ok || !j.id) throw new PersonError(j.error ?? "That didn't work. Try again.");
      router.push(`/home/blocks/${j.id}`);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }
  return (
    <>
      <button type="button" className="kind-row press" onClick={handleAdd} disabled={Boolean(step)}>
        <span className="tile" style={{ background: "var(--matcha-light, var(--yuzu-light))" }}><Svg svg={icon} /></span>
        <span className="grow"><strong>Reply or refund</strong><span className="sub">{step ?? "Questions, commissions or bookings: paid when you deliver in time; if you don't, it goes back to the fan."}</span></span>
        <Svg svg={plus} />
      </button>
      {error && <div className="alert" role="alert">{error}</div>}
    </>
  );
}
