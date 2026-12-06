"use client";

import { formatAmount } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { InvoiceView } from "@/lib/invoices";
import { getPocket, payRequest, spendable, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { Bill } from "../../_ui/Bill";

const POLL_MS = 4000;

/** Pay a bill from the pocket. It turns Paid for both sides, with a receipt anyone can check. */
export function PayBill({ view, signedIn, isIssuer, settings, rpId }: { view: InvoiceView; signedIn: boolean; isIssuer: boolean; settings: PocketSettings; rpId: string }) {
  const router = useRouter();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set once this device has paid: the page keeps checking until the bill itself reads Paid, since
  // the payment can land on the seller's side a moment after the payer's pocket finishes.
  const [paidHere, setPaidHere] = useState(false);
  const total = formatAmount(BigInt(view.total), view.assetId);
  const watching = view.state === "paying" || (paidHere && view.state !== "paid");
  useEffect(() => {
    if (!watching) return;
    const t = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [watching, router]);

  async function handlePay() {
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new Error("Open your pocket and add money first.");
      const have = await spendable(pocket, view.assetId);
      if (have < BigInt(view.total)) throw new Error(`Your pocket has ${formatAmount(have, view.assetId)} ready; this needs ${total}. ${view.assetId === "ckb" ? "Add money" : "Add RUSD"} first.`);
      setStep(`Paying ${total}…`);
      const r = await fetch(`/api/bills/${view.slug}/pay`, { method: "POST" });
      const j = (await r.json().catch(() => ({}))) as { invoice?: string; paymentHash?: string; price?: string; payAsset?: string; error?: string };
      if (!r.ok || !j.invoice || !j.paymentHash || !j.price) throw new Error(j.error ?? "The payment couldn't be started. Nothing was charged.");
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

  const payable = view.state === "open" || view.state === "overdue";
  return (
    <main className="pocket-body" style={{ gap: 14 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="sub">From tsunagu/{view.issuerHandle}</span>
        <h1 className="display" style={{ margin: 0, fontSize: 22 }}>{view.state === "paid" ? `You paid ${view.issuerName}'s bill` : `Pay ${view.issuerName}'s bill`} <span lang="ja" className="sub" style={{ fontSize: 14 }}>請求</span></h1>
      </div>
      <Bill view={view} />
      {view.state === "void" && <p className="hint">{view.issuerName} cancelled this bill. Nothing is owed.</p>}
      {watching && <p className="hint" role="status">The payment is on its way. This page updates when it lands.</p>}
      {payable && !paidHere && <p className="hint">Once you pay, it turns Paid for both of you, with a receipt anyone can check.</p>}
      {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {error && <div className="alert" role="alert">{error}</div>}
      {payable && !paidHere && (isIssuer ? <p className="hint">This is your own invoice.</p>
        : !signedIn ? <Link href="/start" className="btn">Get a Tsunagu pocket to pay</Link>
        : <button type="button" className="btn" disabled={Boolean(step)} onClick={handlePay}>Pay {total}</button>)}
    </main>
  );
}
