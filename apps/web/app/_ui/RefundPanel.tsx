"use client";

import { formatAmount, REFUND_REASON_MAX } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { abandonRequest, getPocket, payRequest, spendable, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { friendlyError, PersonError } from "@/lib/person-error";
import type { RefundView } from "@/lib/refunds";

type Props = {
  view: RefundView;
  role: "creator" | "payer";
  /** Only the creator pays, so only she needs the pocket settings. */
  settings?: PocketSettings; rpId?: string;
};

/** The pocket holds less than the refund: what it has, so the panel can say what is missing. */
class NotEnough extends Error {
  constructor(public readonly have: bigint) { super("not enough"); }
}

/**
 * A sale's refund (ADR-190). The creator sees what it costs her and sends it from her pocket; the
 * payer sees that money is coming back, and the returning payment's hash once it is on its way.
 */
export function RefundPanel({ view, role, settings, rpId }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [short, setShort] = useState<bigint | null>(null);
  const fmt = (v: string | bigint) => formatAmount(BigInt(v), view.assetId);

  if (view.state === "paid" || view.state === "sending") {
    return (
      <div className="card refund-done" data-testid="refund-state" data-state={view.state} style={{ gap: 6 }}>
        <span className="stamp" style={{ alignSelf: "flex-start" }}>{view.state === "paid" ? "Refunded" : "Refund on its way"}</span>
        <strong>{role === "payer"
          ? (view.state === "paid" ? `${fmt(view.toPayer)} came back to your pocket` : `${fmt(view.toPayer)} is on its way back to your pocket`)
          : (view.state === "paid" ? `You refunded ${view.payerName} ${fmt(view.toPayer)}` : `Your refund of ${fmt(view.toPayer)} is on its way to ${view.payerName}`)}</strong>
        {view.reason && <span className="sub">&ldquo;{view.reason}&rdquo;</span>}
        {view.state === "sending" && role === "payer" && <span className="sub">It lands the next time your pocket is open. Open it to collect it.</span>}
        {view.paymentHash && <span className="sub" style={{ wordBreak: "break-all" }}>Returning payment <code data-testid="refund-hash">{view.paymentHash}</code></span>}
        {view.receiptSlug && <Link href={`/r/${view.receiptSlug}`} className="btn second small" style={{ alignSelf: "flex-start" }}>Refund receipt</Link>}
        {role === "payer" && view.state === "sending" && <Link href="/pocket" className="btn small" style={{ alignSelf: "flex-start" }}>Open my pocket</Link>}
      </div>
    );
  }
  if (role === "payer") return null;
  if (view.refusal) {
    return <p className="hint" data-testid="refund-unavailable" style={{ margin: 0 }}>Refund: {view.refusal}.</p>;
  }

  async function send() {
    if (!settings || !rpId) return;
    setError(null); setShort(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new PersonError("Open your pocket and add money first.");
      const have = await spendable(pocket, view.assetId);
      if (have < BigInt(view.fromCreator)) throw new NotEnough(have);
      setStep(`Sending ${fmt(view.toPayer)} back to ${view.payerName}…`);
      const r = await fetch("/api/refunds", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ source: view.sourceRequestId, reason: reason.trim() || undefined }) });
      const j = (await r.json().catch(() => ({}))) as { id?: string; invoice?: string; paymentHash?: string; price?: string; payAsset?: string; error?: string };
      if (!r.ok || !j.id || !j.invoice || !j.paymentHash || !j.price) throw new PersonError(j.error ?? "The refund couldn't start. Nothing was sent.");
      const status = await payRequest(pocket, { id: j.id, invoice: j.invoice, paymentHash: j.paymentHash, price: j.price, payAsset: j.payAsset });
      if (status === "Failed") {
        abandonRequest(j.id);
        throw new PersonError("The refund didn't go through. Nothing left your pocket; try again.");
      }
      await fetch(`/api/payment-requests/${j.id}`).catch(() => undefined);
      setStep(null); setOpen(false);
      router.refresh();
    } catch (e) {
      setStep(null);
      if (e instanceof NotEnough) { setShort(e.have); return; }
      setError(friendlyError(e, "The refund didn't start. Nothing was sent; try again."));
    }
  }

  if (!open) {
    return <button type="button" className="btn second small" onClick={() => setOpen(true)} data-testid="refund-open" style={{ alignSelf: "flex-start" }}>Refund this payment</button>;
  }
  return (
    <div className="card" style={{ gap: 8 }} data-testid="refund-panel">
      <strong>Refund {view.payerName} in full</strong>
      <span className="sub" data-testid="refund-breakdown">
        {view.payerName} gets back everything they paid: {fmt(view.toPayer)}. Your pocket sends {fmt(view.fromCreator)}: that plus the network&apos;s 1% fee on the way back ({fmt(view.returnFee)}).
        Tsunagu&apos;s 1% on the original sale is not returned, so refunding costs you {fmt(view.creatorCost)} more than you received. It leaves your earnings, and this can&apos;t be undone.
      </span>
      {(view.purpose === "unlock" || view.purpose === "metered") && (
        <span className="sub" data-testid="refund-access">Once it lands, Tsunagu stops giving {view.payerName} the {view.purpose === "unlock" ? "file" : "chapter"}&apos;s key, so it won&apos;t open for them here again. A copy they already saved on their own device can&apos;t be taken back.</span>
      )}
      <label className="form-field"><span>A note for {view.payerName} (optional)</span>
        <input value={reason} maxLength={REFUND_REASON_MAX} onChange={(e) => setReason(e.target.value)} placeholder="Sold out, sorry" data-testid="refund-reason" /></label>
      {short !== null && (
        <div className="alert" role="alert" data-testid="refund-not-enough">
          <strong>You need {fmt(BigInt(view.fromCreator) - short)} more</strong>
          <span style={{ display: "block" }}>Your pocket has {fmt(short)} ready to spend. Nothing was sent.</span>
          <Link href="/pocket/add" className="btn small" style={{ marginTop: 6 }}>Add money to my pocket</Link>
        </div>
      )}
      {step && <p className="hint" role="status" aria-live="polite" style={{ margin: 0 }}>{step}</p>}
      {error && <div className="alert" role="alert">{error}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn" disabled={Boolean(step)} onClick={send} data-testid="refund-send">Send {fmt(view.fromCreator)} back</button>
        <button type="button" className="btn second" disabled={Boolean(step)} onClick={() => setOpen(false)}>Keep the sale</button>
      </div>
    </div>
  );
}
