"use client";

import { DELIVERY_NOTE_MAX, formatAmount } from "@tsunagu/core";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ShopOrderView } from "@/lib/shop";
import { Scene } from "../../_ui/Scene";
import { LocalTime } from "../../_ui/LocalTime";
import { WaitingNotice } from "../../_ui/WaitingNotice";
import { send } from "@/lib/send";

const POLL_MS = 4000;

/** Paid → sent → received, with the seller's and buyer's own step on the same page. */
export function OrderStatus({ view, role }: { view: ShopOrderView; role: "buyer" | "seller" }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // While the payment is on its way, keep the page current.
  useEffect(() => {
    if (view.paid !== "waiting") return;
    const t = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [view.paid, router]);

  async function act(action: "send" | "receive") {
    setBusy(true); setError(null);
    const r = await send(`/api/shop/orders/${view.id}`, { method: "PATCH", json: { action, note: note.trim() } });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    router.refresh();
  }

  const total = formatAmount(BigInt(view.total), view.assetId);
  const where = view.delivery ? `${view.delivery.label}${view.delivery.kind === "courier" ? ` · delivery ${formatAmount(BigInt(view.delivery.fee), view.assetId)}` : ""}` : "";
  return (
    <>
    <Scene height={278} bg="var(--matcha-light)" patternArt="/art/boardfshoppaid-1.svg" art="/art/boardfshoppaid-2.svg" tate="注文"
      back={role === "seller" ? { href: "/home/shop-orders", label: "Back to Orders to send" } : { href: `/${view.creatorHandle}`, label: `Back to ${view.creatorName}'s page` }}
      {...(view.paid === "paid" ? { seal: { en: "Paid", ja: "支払済" } } : {})} />
    <main className="status-body" data-testid="shop-order" data-paid={view.paid} data-status={view.status}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
        {view.paid !== "paid" && <span className={`pill ${view.paid === "failed" || view.paid === "refunded" ? "no" : "wait"}`}>{view.paid === "refunded" ? "Refunded" : view.paid === "failed" ? "Not paid" : "On its way"}</span>}
        <h1 className="display status-title beside-seal" style={{ margin: 0 }}>
          {view.paid === "refunded" ? (role === "seller" ? `You refunded ${view.buyerName}` : `${view.creatorName} refunded this order`) : view.paid === "failed" ? "This order wasn't paid" : view.paid === "waiting" ? "Your payment is on its way"
            : role === "seller" ? `${view.buyerName} ordered` : view.status === "received" ? "Delivered!" : view.status === "sent" ? `${view.creatorName} sent it!` : "Order placed!"}
        </h1>
        {view.paid === "paid" && <span className="sub">{total} {role === "seller" ? "paid to you" : `paid to ${view.creatorName}`}{view.paidAt && <> · <LocalTime iso={view.paidAt} /></>}</span>}
      </div>
      {role === "buyer" && view.paid === "waiting" && <WaitingNotice requestId={view.requestId} name={view.creatorName} amount={formatAmount(BigInt(view.total), view.assetId)} />}
      <ol className="timeline" aria-label="Order progress">
        <li data-done={view.paid === "paid"}><span className="dot" /><span><strong>Paid</strong><span className="sub" style={{ display: "block" }}>{view.paid === "paid" ? (role === "buyer" ? `Your money reached ${view.creatorName}` : "The money reached you") : view.paid === "refunded" ? "Paid, then refunded in full" : "Waiting for the payment to land"}</span></span></li>
        <li data-done={view.status !== "new"}><span className="dot" /><span><strong>Sent</strong><span className="sub" style={{ display: "block" }}>{view.sentAt ? <><LocalTime iso={view.sentAt} />{view.sentNote ? ` · "${view.sentNote}"` : ""}</> : role === "buyer" ? `${view.creatorName} marks it sent, with a note` : "You mark it sent, with a note"}</span></span></li>
        <li data-done={view.status === "received"}><span className="dot" /><span><strong>Received</strong><span className="sub" style={{ display: "block" }}>{view.receivedAt ? <LocalTime iso={view.receivedAt} /> : view.buyerId ? (role === "buyer" ? "You confirm it here when it arrives" : `${view.buyerName} confirms it arrived`) : "You mark it received once they have it"}</span></span></li>
      </ol>
      <div className="card" style={{ gap: 6 }}>
        <div className="kv"><strong>{view.title}{view.variantLabel && <span data-testid="order-variant"> · {view.variantLabel}</span>}</strong><span>× {view.quantity}</span></div>
        <span className="sub">{where}</span>
        {view.note && <span className="sub">{view.delivery?.kind === "courier" ? "Ship to" : "Note"}: &ldquo;{view.note}&rdquo;</span>}
        {view.discount && <>
          <div className="kv"><span>Before the code</span><span>{formatAmount(BigInt(view.discount.listTotal), view.assetId)}</span></div>
          <div className="kv" data-testid="order-discount"><span>Code {view.discount.code}</span><span>−{formatAmount(BigInt(view.discount.off), view.assetId)}</span></div>
        </>}
        <div className="kv"><span>Total</span><strong>{total}</strong></div>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {role === "seller" && view.paid === "paid" && view.status === "new" && (
        <>
          <label className="form-field"><span>A note for {view.buyerName} (tracking number, meeting place)</span>
            <textarea rows={2} maxLength={DELIVERY_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <button type="button" className="btn" disabled={busy} onClick={() => act("send")}>Mark as sent</button>
        </>
      )}
      {/* A Lightning buyer has no account: the seller marks it received once they have it. */}
      {role === "seller" && !view.buyerId && view.paid === "paid" && view.status === "sent" && (
        <button type="button" className="btn second" disabled={busy} onClick={() => act("receive")} data-testid="seller-mark-received">They have it: mark received</button>
      )}
      {/* "I got it" only once it has left the seller: nothing can arrive before it's sent. */}
      {role === "buyer" && view.paid === "paid" && view.status === "sent" && (
        <button type="button" className="btn" disabled={busy} onClick={() => act("receive")}>I got it</button>
      )}
      {role === "buyer" && view.paid === "paid" && view.status === "new" && (
        <p className="hint" data-testid="shop-wait-send">{view.creatorName} gets it ready next and marks it sent, with a note. You&apos;ll confirm it here when it arrives.</p>
      )}
    </main>
    </>
  );
}
