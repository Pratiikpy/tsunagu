"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { InvoiceView } from "@/lib/invoices";
import { Bill } from "../../../_ui/Bill";
import { ShareTools } from "../../../_ui/ShareTools";
import { send } from "@/lib/send";

/** One invoice for its creator: the bill, its pay link and QR code, and cancelling it. */
export function InvoiceDetail({ view, payUrl, lightning = false }: { view: InvoiceView; payUrl: string; /** The client may pay from any Lightning wallet, no sign-up. */ lightning?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function handleVoid() {
    setBusy(true); setError(null);
    const r = await send(`/api/invoices/${view.id}/void`);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    router.refresh();
  }
  const payable = view.state === "open" || view.state === "overdue";
  return (
    <main className="pocket-body" style={{ gap: 14, borderTop: 0 }}>
      <Bill view={view} />
      {view.contact && (
        <div className="kv" data-testid="invoice-contact">
          <span className="sub">How to reach {view.client} (only you see this)</span>
          <strong style={{ overflowWrap: "anywhere", textAlign: "right" }}>{view.contact}</strong>
        </div>
      )}
      {payable && <ShareTools url={payUrl} title={`${view.number} for ${view.client}`} heading={view.contact ? `Send it to ${view.client} (${view.contact})` : "Send it to your client"} hint={lightning
        ? "Send the link, or let them scan the code. They can pay from any Bitcoin Lightning wallet with no sign-up, or from a Tsunagu pocket; the link explains both."
        : "Send the link, or let them scan the code. They pay from a Tsunagu pocket: the link walks them through getting one with their face or fingerprint (a few minutes). Lightning payments open once your pocket takes Bitcoin payments."} />}
      {error && <div className="alert" role="alert">{error}</div>}
      {payable && <button type="button" className="btn second plain" disabled={busy} onClick={handleVoid}>Cancel this invoice</button>}
    </main>
  );
}
