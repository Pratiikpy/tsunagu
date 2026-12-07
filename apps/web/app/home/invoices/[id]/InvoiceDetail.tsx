"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { InvoiceView } from "@/lib/invoices";
import { Bill } from "../../../_ui/Bill";
import { ShareTools } from "../../../_ui/ShareTools";

/** One invoice for its creator: the bill, its pay link and QR code, and cancelling it. */
export function InvoiceDetail({ view, payUrl }: { view: InvoiceView; payUrl: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function handleVoid() {
    setBusy(true); setError(null);
    const r = await fetch(`/api/invoices/${view.id}/void`, { method: "POST" }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!r?.ok) { setError(j.error ?? "That didn't work. Try again."); return; }
    router.refresh();
  }
  const payable = view.state === "open" || view.state === "overdue";
  return (
    <main className="pocket-body" style={{ gap: 14 }}>
      <Link href="/home/invoices" className="see-all">← Invoices</Link>
      <Bill view={view} />
      {view.contact && (
        <div className="kv" data-testid="invoice-contact">
          <span className="sub">How to reach {view.client} (only you see this)</span>
          <strong style={{ overflowWrap: "anywhere", textAlign: "right" }}>{view.contact}</strong>
        </div>
      )}
      {payable && <ShareTools url={payUrl} title={`${view.number} for ${view.client}`} heading={view.contact ? `Send it to ${view.client} (${view.contact})` : "Send it to your client"} hint="Send the link, or let them scan the code. They pay from their Tsunagu pocket." />}
      {error && <div className="alert" role="alert">{error}</div>}
      {payable && <button type="button" className="btn second plain" disabled={busy} onClick={handleVoid}>Cancel this invoice</button>}
    </main>
  );
}
