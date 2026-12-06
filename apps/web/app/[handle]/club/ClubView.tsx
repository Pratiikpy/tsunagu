"use client";

import { formatAmount, RENEW_OPENS_MS, type AssetId } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { MemberView } from "@/lib/memberships";
import { getPocket, payRequest, spendable, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { LocalTime } from "../../_ui/LocalTime";
import { LocalPrice } from "../../_ui/LocalPrice";

type Props = {
  handle: string; name: string; blockId: string; title: string; price: string; perks: string[]; description: string; members: number;
  member: MemberView | null; signedIn: boolean; isCreator: boolean; settings: PocketSettings; rpId: string;
  /** What the price is in. */
  asset: AssetId;
};

const POLL_MS = 4000;

export function ClubView({ asset, handle, name, blockId, title, price, perks, description, members, member, signedIn, isCreator, settings, rpId }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paidHere, setPaidHere] = useState(false);
  const cost = formatAmount(BigInt(price), asset);
  const state = member?.state ?? "joining";
  const watching = Boolean(member?.paying) || (paidHere && !member?.paying && (state === "joining" || state === "renew_due" || state === "grace" || state === "lapsed"));
  useEffect(() => {
    if (!watching) return;
    const t = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [watching, router]);
  useEffect(() => { if (state === "active") setPaidHere(false); }, [state]);

  async function handlePay() {
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new Error("Open your pocket and add money first.");
      const have = await spendable(pocket, asset);
      if (have < BigInt(price)) throw new Error(`Your pocket has ${formatAmount(have, asset)} ready; this needs ${formatAmount(BigInt(price), asset)}. ${asset === "ckb" ? "Add money" : "Add RUSD"} first.`);
      setStep(`Paying ${cost}…`);
      const r = await fetch(`/api/memberships/${blockId}/pay`, { method: "POST" });
      const j = (await r.json().catch(() => ({}))) as { invoice?: string; paymentHash?: string; price?: string; payAsset?: string; error?: string };
      if (!r.ok || !j.invoice || !j.paymentHash || !j.price) throw new Error(j.error ?? "That couldn't start. Nothing was charged.");
      const status = await payRequest(pocket, { invoice: j.invoice, paymentHash: j.paymentHash, price: j.price, payAsset: j.payAsset });
      if (status === "Failed") throw new Error("The payment didn't go through. Nothing was taken.");
      setStep(null);
      setPaidHere(true);
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
  }

  async function handleStop() {
    setError(null);
    const r = await fetch(`/api/memberships/${blockId}/stop`, { method: "POST" }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    if (!r?.ok) { setError(j.error ?? "That didn't work. Try again."); return; }
    router.refresh();
  }

  const end = member?.periodEnd ?? null;
  const renewOpens = end ? new Date(Date.parse(end) - RENEW_OPENS_MS).toISOString() : null;
  const due = state === "renew_due" || state === "grace";
  const heading = state === "joining" || state === "lapsed" ? `Join ${title}` : due ? `Stay in ${title}?` : state === "cancelled" ? `${title}: you've stopped` : `You're in ${title}!`;
  return (
    <main className="pocket-body" style={{ gap: 14 }} data-testid="club" data-state={state}>
      <Link href={`/${handle}`} className="see-all">← {name}&apos;s page</Link>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
        <span className={`pill ${member?.perks ? "ok" : due ? "wait" : ""}`}>{member?.perks ? (due ? "Renew 更新" : "Member 会員") : "Club 会員"}</span>
        <h1 className="display" style={{ margin: 0, fontSize: 22 }}>{heading}</h1>
        <span className="sub">{cost} a month<LocalPrice shannons={price} asset={asset} /> · {members} member{members === 1 ? "" : "s"}</span>
      </div>
      {description && <p style={{ margin: 0 }}>{description}</p>}
      <div className="card" style={{ gap: 6 }}>
        <strong>{member?.perks ? "What you get" : "Members get"}</strong>
        <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>{perks.map((p) => <li key={p}>{p}</li>)}</ul>
      </div>
      {member?.perks && end && (
        <p className="hint" data-testid="club-period">
          {state === "cancelled" ? <>You&apos;ve stopped renewing. Your perks last until <LocalTime iso={end} style="date" />.</>
            : state === "grace" ? <>Your month ended <LocalTime iso={end} style="date" />. Approve within three days to keep your perks.</>
            : due ? <>This month ends <LocalTime iso={end} style="date" />. Nothing is taken unless you approve.</>
            : <>Paid through <LocalTime iso={end} style="date" />. Renewal opens <LocalTime iso={renewOpens as string} style="date" /> and waits for your approval in My clubs, from your pocket. Nothing is taken automatically.</>}
        </p>
      )}
      {(state === "joining" || state === "lapsed") && !watching && <p className="hint">You approve each month with one tap. Nothing is taken automatically.</p>}
      {watching && <p className="hint" role="status">Your payment is on its way. This page updates when it lands.</p>}
      {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {error && <div className="alert" role="alert">{error}</div>}
      {isCreator ? <p className="hint">This is your own club.</p>
        : !signedIn ? <Link href="/start" className="btn">Get a Tsunagu pocket to join</Link>
        : watching ? null
        : state === "joining" || state === "lapsed" ? <button type="button" className="btn" disabled={Boolean(step)} onClick={handlePay}>Join for {cost}</button>
        : due || state === "cancelled" ? (
          <>
            <button type="button" className="btn" disabled={Boolean(step)} onClick={handlePay}>{state === "cancelled" ? `Rejoin for ${cost}` : `Approve ${cost}`}</button>
            {due && <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={handleStop}>Not this month</button>}
          </>
        ) : <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={handleStop}>Stop renewing</button>}
    </main>
  );
}
