"use client";

import { DELIVERY_NOTE_MAX, formatAmount } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ShopOrderView } from "@/lib/shop";
import { LocalTime } from "../../_ui/LocalTime";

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
    const r = await fetch(`/api/shop/orders/${view.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, note: note.trim() }) }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!r?.ok) { setError(j.error ?? "That didn't work. Try again."); return; }
    router.refresh();
  }

  const total = formatAmount(BigInt(view.total), view.assetId);
  const where = view.delivery ? `${view.delivery.label}${view.delivery.kind === "courier" ? ` · delivery ${formatAmount(BigInt(view.delivery.fee), view.assetId)}` : ""}` : "";
  return (
    <main className="pocket-body" style={{ gap: 14 }} data-testid="shop-order" data-paid={view.paid} data-status={view.status}>
      <Link href={role === "seller" ? "/home/shop-orders" : `/${view.creatorHandle}`} className="see-all">← {role === "seller" ? "Orders to send" : `${view.creatorName}'s page`}</Link>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
        <span className={`pill ${view.paid === "paid" ? "ok" : view.paid === "failed" ? "no" : "wait"}`}>{view.paid === "paid" ? "Paid 支払済" : view.paid === "failed" ? "Not paid" : "On its way"}</span>
        <h1 className="display" style={{ margin: 0, fontSize: 22 }}>
          {view.paid === "failed" ? "This order wasn't paid" : view.paid === "waiting" ? "Your payment is on its way"
            : role === "seller" ? `${view.buyerName} ordered` : view.status === "received" ? "Delivered!" : view.status === "sent" ? `${view.creatorName} sent it!` : "Order placed!"}
        </h1>
        {view.paid === "paid" && <span className="sub">{total} {role === "seller" ? "paid to you" : `paid to ${view.creatorName}`}{view.paidAt && <> · <LocalTime iso={view.paidAt} /></>}</span>}
      </div>
      <ol className="timeline" aria-label="Order progress">
        <li data-done={view.paid === "paid"}><span className="dot" /><span><strong>Paid</strong><span className="sub" style={{ display: "block" }}>{view.paid === "paid" ? "The money reached the seller" : "Waiting for the payment to land"}</span></span></li>
        <li data-done={view.status !== "new"}><span className="dot" /><span><strong>Sent</strong><span className="sub" style={{ display: "block" }}>{view.sentAt ? <><LocalTime iso={view.sentAt} />{view.sentNote ? ` · "${view.sentNote}"` : ""}</> : "The seller marks it sent, with a note"}</span></span></li>
        <li data-done={view.status === "received"}><span className="dot" /><span><strong>Received</strong><span className="sub" style={{ display: "block" }}>{view.receivedAt ? <LocalTime iso={view.receivedAt} /> : "The buyer confirms it arrived"}</span></span></li>
      </ol>
      <div className="card" style={{ gap: 6 }}>
        <div className="kv"><strong>{view.title}</strong><span>× {view.quantity}</span></div>
        <span className="sub">{where}</span>
        {view.note && <span className="sub">Note: &ldquo;{view.note}&rdquo;</span>}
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
      {role === "buyer" && view.paid === "paid" && view.status !== "received" && (
        <button type="button" className={view.status === "sent" ? "btn" : "btn second plain"} disabled={busy} onClick={() => act("receive")}>I got it</button>
      )}
    </main>
  );
}
