"use client";

import { DELIVERY_NOTE_MAX, formatAmount, type AssetId } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { abandonRequest, getPocket, payRequest, pocketNow, spendable, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { PaymentFailed } from "../../_ui/PaymentFailed";
import { Scene } from "../../_ui/Scene";
import { LocalPrice } from "../../_ui/LocalPrice";
import { LightningCheckout } from "../../_ui/LightningCheckout";
import { belowLightningFloor, lightningFloorLine } from "../../_ui/lightningFloor";
import { friendlyError, PersonError } from "@/lib/person-error";
import { isNoPocket, NoPocketError } from "@/lib/no-pocket";
import { SetUpPocket } from "../../_ui/SetUpPocket";
import { useDraft } from "../../_ui/useDraft";

type Option = { id: string; kind: "meetup" | "courier"; label: string; fee: string };
type Props = {
  handle: string; name: string; blockId: string; title: string; description: string; photo: string | null; price: string; maxPerOrder: number; left: number | null;
  delivery: Option[]; signedIn: boolean;
  /** Signed in with a pocket somewhere: without one, setting it up is the main action (F-3). */
  hasPocket?: boolean; isCreator: boolean; settings: PocketSettings; rpId: string;
  /** Units in someone's checkout that is not paid yet: back on sale if it isn't paid. */
  inCheckout?: number;
  /** What the price is in. */
  asset: AssetId;
  /** The creator can receive Lightning payments now: anyone may buy from a Lightning wallet, no sign-up. */
  lightning?: boolean;
  /** The smallest order total Lightning is offered for (ADR-112), in the item's units; null when it couldn't be priced. */
  lightningMin?: string | null;
};

/** Choose how many and how to get it, then pay from the pocket (F_Shop). */
export function ShopCheckout({ asset, handle, name, blockId, title, description, photo, price, maxPerOrder, left, inCheckout = 0, delivery, signedIn, hasPocket = true, isCreator, settings, rpId, lightning = false, lightningMin = null }: Props) {
  const router = useRouter();
  const most = Math.max(0, Math.min(maxPerOrder, left ?? maxPerOrder));
  const back = `/${handle}/shop?b=${blockId}`;
  // How many, how to get it and the note or address are kept while the fan signs up or opens a
  // pocket and comes back (ADR-171). Only in this tab's storage; the address never leaves the browser until paid.
  const [draft, setDraft, clearDraft] = useDraft(`shop:${blockId}`, { quantity: "", choice: "", note: "" });
  const quantity = Math.max(Math.min(1, most), Math.min(most, Number.parseInt(draft.quantity, 10) || 1));
  const setQuantity = (q: number) => setDraft({ quantity: String(q) });
  const choice = delivery.some((d) => d.id === draft.choice) ? draft.choice : delivery[0]?.id ?? "";
  const setChoice = (c: string) => setDraft({ choice: c });
  const note = draft.note;
  const setNote = (n: string) => setDraft({ note: n });
  /** How the seller reaches a Lightning buyer, who has no account (QA area I F2). */
  const [contact, setContact] = useState("");
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The hub read the payment as failed: the F_Failed screen, with what the pocket holds now. */
  const [failed, setFailed] = useState<{ pocketNow: bigint | null } | null>(null);
  const option = delivery.find((d) => d.id === choice);
  const unit = BigInt(price);
  const total = unit * BigInt(quantity) + BigInt(option?.fee ?? "0");
  const needsAddress = option?.kind === "courier";
  const soldOut = left === 0;
  const fmt = (v: bigint) => formatAmount(v, asset);
  /** Paying with Bitcoin Lightning (PLAN 10.1): the order as it was when Lightning was chosen. */
  const [withLightning, setWithLightning] = useState<Record<string, unknown> | null>(null);
  /** Lightning chosen: only then is the buyer asked how to be reached (visual audit P2 #12). */
  const [lnChosen, setLnChosen] = useState(false);
  // Below the floor the bridge's fee would be most of the order: Lightning steps aside until it grows.
  const lnTooSmall = lightning && belowLightningFloor(total, lightningMin);

  function startLightning() {
    setLnChosen(true);
    if (needsAddress && note.trim().length === 0) { setError("Where should it be sent? Add the address."); return; }
    setError(null);
    if (contact.trim().length < 3) { setError(`Add how ${name} can reach you: an email, a Telegram name or a phone number.`); return; }
    setWithLightning({ kind: "shop", blockId, quantity, deliveryId: choice, contact: contact.trim(), ...(note.trim() ? { note: note.trim() } : {}) });
  }

  async function handlePay() {
    if (needsAddress && note.trim().length === 0) { setError("Where should it be sent? Add the address."); return; }
    setError(null);
    try {
      setStep("Unlocking your pocket: approve with your face, fingerprint or screen lock…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new NoPocketError();
      const have = await spendable(pocket, asset);
      if (have < total) throw new PersonError(`Your pocket has ${formatAmount(have, asset)} ready; this needs ${formatAmount(total, asset)}. ${asset === "ckb" ? "Add money" : "Add RUSD"} first.`);
      setStep(`Paying ${fmt(total)}…`);
      const r = await fetch(`/api/shop/${blockId}/buy`, {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ quantity, deliveryId: choice, note: note.trim() }),
      });
      const j = (await r.json().catch(() => ({}))) as { id?: string; orderId?: string; invoice?: string; paymentHash?: string; price?: string; payAsset?: string; error?: string };
      if (!r.ok || !j.id || !j.orderId || !j.invoice || !j.paymentHash || !j.price) throw new PersonError(j.error ?? "The order couldn't be started. Nothing was charged.");
      const status = await payRequest(pocket, { invoice: j.invoice, paymentHash: j.paymentHash, price: j.price, payAsset: j.payAsset });
      if (status === "Failed") {
        // Give the unit back at once rather than in a few minutes (QA area C, finding 3).
        abandonRequest(j.id);
        setStep(null); setFailed({ pocketNow: await pocketNow(pocket, asset) }); return;
      }
      clearDraft();
      router.push(`/shop-orders/${j.orderId}`);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  if (failed) {
    return <PaymentFailed name={name} handle={handle} amount={fmt(total)} pocketNow={failed.pocketNow === null ? null : fmt(failed.pocketNow)}
      retryLabel={`Try again: pay ${fmt(total)}`} onRetry={() => { setFailed(null); void handlePay(); }} testId="shop-failed" />;
  }

  return (
    <>
    <Scene height={300} bg="var(--yuzu-light)" patternArt="/art/boardfshop-1.svg" art={photo ? undefined : "/art/boardfshop-2.svg"}
      back={{ href: `/${handle}`, label: `Back to ${name}'s page` }} tate="商品">
      {photo && <img src={`/api/images/${photo}`} alt={title} className="scene-photo" data-testid="shop-photo-view" />}
    </Scene>
    <main className="status-body">
      <div>
        <h1 className="display status-title">{title}</h1>
        <span className="sub">{fmt(unit)} each{left !== null ? ` · ${left === 0 ? "sold out" : `${left} left`}` : ""}</span>
      </div>
      {description && <p style={{ margin: 0 }}>{description}</p>}
      {soldOut ? (
        <div className="card" data-testid="sold-out">
          <strong>Sold out{inCheckout > 0 ? " for now" : ""}</strong>
          <span className="sub">{inCheckout > 0
            ? `${inCheckout === 1 ? "One is" : `${inCheckout} are`} in someone's checkout. If it isn't paid, it's back here within a few minutes.`
            : `${name} may add more later.`}</span>
        </div>
      ) : (
        <>
          <div className="kv"><strong>How many</strong>
            <span className="stepper">
              <button type="button" aria-label="One fewer" disabled={quantity <= 1 || Boolean(withLightning)} onClick={() => setQuantity(quantity - 1)}>−</button>
              <span className="display" data-testid="quantity" style={{ fontSize: 20, minWidth: 20, textAlign: "center" }}>{quantity}</span>
              <button type="button" aria-label="One more" disabled={quantity >= most || Boolean(withLightning)} onClick={() => setQuantity(quantity + 1)}>+</button>
            </span></div>
          <div role="radiogroup" aria-label="How to get it" style={{ display: "grid", gap: 8 }}>
            {delivery.map((d) => (
              <button key={d.id} type="button" role="radio" aria-checked={choice === d.id} className="choice press" disabled={Boolean(withLightning)} onClick={() => setChoice(d.id)}>
                <span className="grow" style={{ textAlign: "left" }}><strong>{d.label}</strong>
                  <span className="sub" style={{ display: "block" }}>{d.kind === "meetup" ? `Free · suggest a time in your note to ${name}` : `Delivery ${fmt(BigInt(d.fee))}`}</span></span>
              </button>
            ))}
          </div>
          <label className="form-field"><span>{needsAddress ? `Ship to, and anything else for ${name} (only ${name} sees this)` : option?.kind === "meetup" ? `When suits you, and any note for ${name} (optional)` : `A note for ${name} (optional)`}</span>
            <textarea rows={2} maxLength={DELIVERY_NOTE_MAX} value={note} readOnly={Boolean(withLightning)} onChange={(e) => setNote(e.target.value)} /></label>
          {lightning && (lnChosen || withLightning) && (
            <label className="form-field"><span>How {name} can reach you, since Lightning needs no account (only {name} sees this)</span>
              <input type="text" maxLength={120} autoComplete="email" placeholder="Email, Telegram name or phone" value={contact} readOnly={Boolean(withLightning)}
                onChange={(e) => setContact(e.target.value)} data-testid="ln-contact" /></label>
          )}
          <div className="card" style={{ gap: 6 }}>
            <div className="kv"><span>{quantity} × {fmt(unit)}</span><span>{fmt(unit * BigInt(quantity))}</span></div>
            {option && option.kind === "courier" && <div className="kv"><span>Delivery</span><span>{fmt(BigInt(option.fee))}</span></div>}
            <div className="kv"><strong>You pay</strong><span><strong data-testid="shop-total">{fmt(total)}</strong><LocalPrice shannons={total} asset={asset} /></span></div>
          </div>
          {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
          {error && (isNoPocket(error) ? <SetUpPocket back={back} label="Set up my pocket" /> : <div className="alert" role="alert">{error}</div>)}
          {withLightning ? (
            <LightningCheckout name={name} what={`${title} × ${quantity}`} request={withLightning} onBack={() => setWithLightning(null)} onPaid={() => router.refresh()}
              paidExtra={<p className="lead" style={{ margin: 0 }} data-testid="ln-shop-next">{name} has your order{option?.kind === "courier" ? ", the address" : ""} and how to reach you, and gets in touch about {option?.kind === "courier" ? "sending it" : "meeting up"}. Keep the receipt: it proves you paid.</p>} />
          ) : isCreator ? <p className="hint">This is your own item.</p>
            : !signedIn && !lightning ? <div className="pay-bar"><Link href={`/start?next=${encodeURIComponent(back)}`} className="btn">Get a Tsunagu pocket to buy</Link></div>
            : signedIn && !hasPocket && !lightning ? <div className="pay-bar"><SetUpPocket asButton back={back} label={`Set up my pocket to pay ${fmt(total)}`} /></div>
            : (
              <>
                {signedIn && hasPocket && <div className="pay-bar"><button type="button" className="btn" disabled={Boolean(step) || quantity < 1} onClick={handlePay}>Pay {fmt(total)}</button></div>}
                {signedIn && !hasPocket && <SetUpPocket asButton back={back} label={`Set up my pocket to pay ${fmt(total)}`} />}
                {lightning && signedIn && <span className="ln-or" aria-hidden="true">or</span>}
                {lightning && (
                  <button type="button" className="btn lightning" data-testid="pay-lightning" disabled={Boolean(step) || quantity < 1 || lnTooSmall} onClick={startLightning}>
                    <span className="bolt" aria-hidden="true">⚡</span>Pay {fmt(total)} with Lightning
                  </button>
                )}
                {lnTooSmall && lightningMin && <p className="hint" style={{ margin: 0 }} data-testid="ln-floor" data-min={lightningMin}>{lightningFloorLine(BigInt(lightningMin), asset)}</p>}
                {lightning && <p className="hint" style={{ margin: 0 }}>From any Bitcoin Lightning wallet: no sign-up, no pocket.{!signedIn && <> Or <Link href={`/start?next=${encodeURIComponent(back)}`}>get a pocket</Link> to pay in {asset === "rusd" ? "RUSD" : "CKB"}.</>}</p>}
              </>
            )}
        </>
      )}
    </main>
    </>
  );
}
