"use client";

import { formatAmount } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { InvoiceView } from "@/lib/invoices";
import { getPocket, payRequest, pocketNow, spendable, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { PaymentFailed } from "../../_ui/PaymentFailed";
import { WaitingNotice } from "../../_ui/WaitingNotice";
import { Bill } from "../../_ui/Bill";
import { Svg } from "../../_ui/Svg";
import { ICONS as RECEIPT } from "../../_boards/V3Receipt";
import { friendlyError, PersonError } from "@/lib/person-error";
import { isNoPocket, NoPocketError } from "@/lib/no-pocket";
import { SetUpPocket } from "../../_ui/SetUpPocket";
import { LightningCheckout } from "../../_ui/LightningCheckout";
import { PaidKnot } from "../../_ui/PaidKnot";
import { PayFooter } from "../../_ui/PayFooter";

const POLL_MS = 4000;

/** Pay a bill from the pocket. It turns Paid for both sides, with a receipt anyone can check. */
export function PayBill({ view, signedIn, hasPocket = true, isIssuer, isPayer, settings, rpId, lightning = false, lightningFloor = null }: { view: InvoiceView; signedIn: boolean; hasPocket?: boolean; isIssuer: boolean; isPayer: boolean; settings: PocketSettings; rpId: string;
  /** The issuer can receive Lightning payments now: anyone with the link may pay from a Lightning wallet, no sign-up (PLAN 10.1). */
  lightning?: boolean;
  /** Lightning isn't offered because the bill is under its floor (ADR-112): the line that says so. */
  lightningFloor?: { min: string; line: string } | null }) {
  const router = useRouter();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set once this device has paid: the page keeps checking until the bill itself reads Paid, since
  // the payment can land on the seller's side a moment after the payer's pocket finishes.
  const [paidHere, setPaidHere] = useState(false);
  /** The request paid from this page, followed while it is on its way. */
  const [paidRequest, setPaidRequest] = useState<string | null>(null);
  /** The hub read the payment as failed: the F_Failed screen, with what the pocket holds now. */
  const [failed, setFailed] = useState<{ pocketNow: bigint | null } | null>(null);
  /** Paying with Bitcoin Lightning instead of a pocket. */
  const [withLightning, setWithLightning] = useState(false);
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
      setStep("Unlocking your pocket: approve with your face, fingerprint or screen lock…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new NoPocketError();
      const have = await spendable(pocket, view.assetId);
      if (have < BigInt(view.total)) throw new PersonError(`Your pocket has ${formatAmount(have, view.assetId)} ready; this needs ${total}. ${view.assetId === "ckb" ? "Add money" : "Add RUSD"} first.`);
      setStep(`Paying ${total}…`);
      const r = await fetch(`/api/bills/${view.slug}/pay`, { method: "POST" });
      const j = (await r.json().catch(() => ({}))) as { id?: string; invoice?: string; paymentHash?: string; price?: string; payAsset?: string; error?: string };
      if (!r.ok || !j.invoice || !j.paymentHash || !j.price) throw new PersonError(j.error ?? "The payment couldn't be started. Nothing was charged.");
      if (j.id) setPaidRequest(j.id);
      const status = await payRequest(pocket, { invoice: j.invoice, paymentHash: j.paymentHash, price: j.price, payAsset: j.payAsset });
      if (status === "Failed") { setStep(null); setFailed({ pocketNow: await pocketNow(pocket, view.assetId) }); return; }
      setStep(null);
      setPaidHere(true);
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  if (failed) {
    return <PaymentFailed name={view.issuerName} handle={view.issuerHandle} amount={total} pocketNow={failed.pocketNow === null ? null : formatAmount(failed.pocketNow, view.assetId)}
      retryLabel={`Try again: pay ${total}`} onRetry={() => { setFailed(null); void handlePay(); }} testId="bill-failed" />;
  }

  const payable = view.state === "open" || view.state === "overdue";
  return (
    <>
      <span className="scene-pattern" style={{ backgroundImage: "url(/art/boardfinvoicepay-bg.svg)", opacity: 0.5 }} />
      <header className="receipt-top">
        <Link href={`/${view.issuerHandle}`} aria-label={`Back to ${view.issuerName}'s page`} className="round-btn press"><Svg svg={RECEIPT[1]} /></Link>
        <h1 style={{ margin: 0, fontWeight: 900, fontSize: 15, flexGrow: 1 }}>{/* The title is true for whoever opens it: the payer, the issuer, or anyone with the link (QA area H). */}
          {view.state === "paid" ? (isPayer ? `You paid ${view.issuerName}'s bill` : `${view.issuerName}'s bill · paid`)
            : view.state === "void" ? `${view.issuerName}'s bill · cancelled`
            : isIssuer ? `Your bill` : `Pay ${view.issuerName}'s bill`}</h1>
        <span lang="ja" aria-hidden="true" className="tate-tag display" style={{ position: "static" }}>請求</span>
      </header>
      <article className="ticket bill-ticket">
        <Svg svg={RECEIPT[2]} />
        <div className="ticket-body"><span className="sub">From {view.issuerName}</span><Bill view={view} /></div>
        <Svg svg={RECEIPT[5]} />
      </article>
      {/* The payer's finish draws its own tied thread; the friends' strip would repeat it. */}
      {!(view.state === "paid" && isPayer) && <img src="/art/boardv3receipt-1.svg" alt="" className="receipt-art" />}
      <div className="receipt-actions">
        {view.state === "void" && <p className="hint">{view.issuerName} cancelled this bill. Nothing is owed.</p>}
        {/* Paid by the person reading it: the same tied-thread finish as a treat, and what to do next (fan audit F-18). */}
        {view.state === "paid" && isPayer && (
          <div className="sheet-title" data-testid="bill-paid-finish">
            <PaidKnot label={`Paid: your bill is tied to ${view.issuerName}`} />
            <p className="lead" style={{ margin: 0 }}>{view.issuerName} has your payment, and the bill reads Paid for both of you.</p>
            {view.receipt && <Link href={`/r/${view.receipt}`} className="btn">See the receipt</Link>}
            <Link href={`/${view.issuerHandle}`} className="btn second plain">Back to {view.issuerName}&apos;s page</Link>
          </div>
        )}
        {watching && (paidRequest
          ? <WaitingNotice requestId={paidRequest} name={view.issuerName} amount={total} />
          : <p className="hint" role="status">The payment is on its way. This page updates when it lands.</p>)}
        {payable && !paidHere && (
          <div className="info-row dashed" style={{ position: "relative" }}>
            <span className="hanko inline" aria-hidden="true" style={{ width: 46, height: 46 }}><span className="display" style={{ fontSize: 11 }}>Paid</span></span>
            <p>Once you pay, it turns <strong>Paid</strong> for both of you, with a receipt anyone can check.</p>
          </div>
        )}
        {payable && !paidHere && !withLightning && signedIn && !isIssuer && (
          <PayFooter payee={view.issuerName} amount={BigInt(view.total)} asset={view.assetId} feeBasisPoints={settings.platformFeeBasisPoints} payingFrom={hasPocket} />
        )}
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {error && (isNoPocket(error) ? <SetUpPocket back={`/bill/${view.slug}`} label="Set up my pocket" /> : <div className="alert" role="alert">{error}</div>)}
        {withLightning && (
          <LightningCheckout name={view.issuerName} what={`bill ${view.number}`} request={{ kind: "invoice", slug: view.slug }}
            onBack={() => setWithLightning(false)} onPaid={() => { setPaidHere(true); router.refresh(); }} />
        )}
        {payable && !paidHere && !withLightning && !signedIn && !isIssuer && (
          // A client who has never heard of Tsunagu: the ways to pay, before any button (creator audit P1-7).
          <section className="card bill-how" aria-labelledby="bill-how-title" data-testid="bill-how">
            <h2 id="bill-how-title" className="label" style={{ margin: 0 }}>How to pay this bill</h2>
            <ul className="bill-how-list">
              {lightning && <li><strong>From a Bitcoin Lightning wallet.</strong> Any wallet that pays with Lightning; no sign-up, no account here. The amount is shown before you pay.</li>}
              <li><strong>From a Tsunagu pocket.</strong> Make one with your face, fingerprint or screen lock (no password), add {view.assetId === "rusd" ? "RUSD" : "CKB"}, and pay. It takes a few minutes, and you come straight back here.</li>
            </ul>
          </section>
        )}
        {payable && !paidHere && !withLightning && (isIssuer ? <p className="hint">This is your own bill.</p>
          : !signedIn && !lightning ? <><Link href={`/start?next=${encodeURIComponent(`/bill/${view.slug}`)}`} className="btn">Get a Tsunagu pocket to pay</Link>{lightningFloor && <p className="hint" style={{ margin: 0 }} data-testid="ln-floor" data-min={lightningFloor.min}>{lightningFloor.line}</p>}</>
          : (
            <>
              {signedIn && hasPocket && <button type="button" className="btn" disabled={Boolean(step)} onClick={handlePay}>Pay {total}</button>}
              {signedIn && !hasPocket && <SetUpPocket asButton back={`/bill/${view.slug}`} label={`Set up my pocket to pay ${total}`} />}
              {lightning && signedIn && <span className="ln-or" aria-hidden="true">or</span>}
              {lightning && (
                <button type="button" className="btn lightning" data-testid="pay-lightning" disabled={Boolean(step)} onClick={() => { setError(null); setWithLightning(true); }}>
                  <span className="bolt" aria-hidden="true">⚡</span>Pay {total} with Lightning
                </button>
              )}
              {lightningFloor && <p className="hint" style={{ margin: 0 }} data-testid="ln-floor" data-min={lightningFloor.min}>{lightningFloor.line}</p>}
              {lightning && <p className="hint" style={{ margin: 0 }}>From any Bitcoin Lightning wallet: no sign-up, no pocket.{!signedIn && <> Or <Link href={`/start?next=${encodeURIComponent(`/bill/${view.slug}`)}`}>get a pocket</Link> to pay in {view.assetId === "rusd" ? "RUSD" : "CKB"}.</>}</p>}
            </>
          ))}
      </div>
    </>
  );
}
