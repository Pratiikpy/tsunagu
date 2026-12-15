"use client";

import type { JoinSetup } from "@tsunagu/core";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { send } from "@/lib/send";
import { LocalTime } from "../../../_ui/LocalTime";

/** What the organizer asks each joiner before they hold (ADR-192): how many, which choice, and her question. */
export function JoinQuestions({ ask, left, quantity, setQuantity, option, setOption, contact, setContact }: {
  ask: JoinSetup; left: number; quantity: number; setQuantity: (n: number) => void;
  option: string; setOption: (o: string) => void; contact: string; setContact: (c: string) => void;
}) {
  const most = Math.max(1, Math.min(ask.maxPerJoiner, left));
  if (most <= 1 && !ask.options.length && !ask.contactPrompt) return null;
  return (
    <div className="join-questions" data-testid="join-questions" style={{ display: "grid", gap: 10, textAlign: "left" }}>
      {most > 1 && (
        <div className="kv" style={{ alignItems: "center" }}>
          <span className="label" id="join-qty">How many</span>
          <span role="group" aria-labelledby="join-qty" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <button type="button" className="round-btn press" aria-label="One fewer" disabled={quantity <= 1} onClick={() => setQuantity(Math.max(1, quantity - 1))}>−</button>
            <strong aria-live="polite" data-testid="join-quantity" style={{ minWidth: 24, textAlign: "center" }}>{quantity}</strong>
            <button type="button" className="round-btn press" aria-label="One more" disabled={quantity >= most} onClick={() => setQuantity(Math.min(most, quantity + 1))}>+</button>
          </span>
        </div>
      )}
      {ask.options.length > 0 && (
        <fieldset className="form-field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label">{ask.optionLabel}</legend>
          <div className="amount-grid" role="group" aria-label={ask.optionLabel}>
            {ask.options.map((o) => <button key={o} type="button" className="amount press" aria-pressed={option === o} onClick={() => setOption(o)} data-testid="join-option">{o}</button>)}
          </div>
        </fieldset>
      )}
      {ask.contactPrompt && (
        <label className="form-field"><span>{ask.contactPrompt}</span>
          <textarea rows={2} maxLength={300} value={contact} onChange={(e) => setContact(e.target.value)} data-testid="join-contact" />
          <span className="sub">Only the organizer sees this.</span></label>
      )}
    </div>
  );
}

/**
 * What the hold covers, said before anyone commits (ADR-192, journeys §1.1): it promises the order
 * fills or the money is yours again, it does not promise delivery, and a joiner can't leave alone.
 */
export function HoldCovers({ creatorName, closes, record }: { creatorName: string; closes: ReactNode; record: string | null }) {
  return (
    <div className="card hold-covers" data-testid="hold-covers" style={{ gap: 6, textAlign: "left" }}>
      <strong>What the hold promises</strong>
      <span className="sub">Either it fills and everyone is charged together, or it doesn&apos;t and your money comes straight back to your pocket. Tsunagu makes sure of that.</span>
      <span className="sub"><strong>It doesn&apos;t promise delivery.</strong> Once you&apos;re charged, getting the thing is between you and {creatorName}, so join organizers you trust.</span>
      <span className="sub"><strong>You can&apos;t leave on your own.</strong> Once held, your money stays in until {closes}. Only {creatorName} can let you out earlier.</span>
      <span className="sub" data-testid="organizer-record">{record ? `${creatorName}'s record: ${record}` : `This is ${creatorName}'s first group order on Tsunagu.`}</span>
    </div>
  );
}

/** A charged joiner's delivery: what the organizer said when it was sent, and "I got it" (ADR-192). */
export function DeliveryStep({ campaignId, delivery, creatorName, title }: {
  campaignId: string; creatorName: string; title: string;
  delivery: { participantId: string; shippedAt: string | null; shipNote: string | null; receivedAt: string | null; option: string | null; quantity: number };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function confirm() {
    setBusy(true); setError(null);
    const r = await send(`/api/campaigns/${campaignId}/joiners/${delivery.participantId}`, { method: "PATCH", json: { action: "receive" } });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    router.refresh();
  }
  return (
    <div className="card" data-testid="join-delivery" data-state={delivery.receivedAt ? "received" : delivery.shippedAt ? "sent" : "waiting"} style={{ gap: 6, textAlign: "left" }}>
      <strong>Your {delivery.quantity > 1 ? `${delivery.quantity} × ` : ""}{title}{delivery.option ? ` (${delivery.option})` : ""} from {creatorName}</strong>
      {delivery.receivedAt ? <span className="sub">You confirmed it arrived · <LocalTime iso={delivery.receivedAt} style="date" />. Thank you: it counts on {creatorName}&apos;s public record.</span>
        : delivery.shippedAt ? <>
          <span className="sub">{creatorName} sent it · <LocalTime iso={delivery.shippedAt} style="date" />{delivery.shipNote ? `: "${delivery.shipNote}"` : ""}</span>
          <button type="button" className="btn" disabled={busy} onClick={confirm} data-testid="join-received">I got it</button>
        </>
        : <span className="sub">{creatorName} hasn&apos;t marked it sent yet. You&apos;ll be told when {creatorName} does.</span>}
      {error && <div className="alert" role="alert">{error}</div>}
    </div>
  );
}
