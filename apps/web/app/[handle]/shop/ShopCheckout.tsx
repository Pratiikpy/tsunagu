"use client";

import { DELIVERY_NOTE_MAX, formatAmount, platformFee, type AssetId } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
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
import "./shop.css";
import { PayingFrom } from "../../_ui/PayFooter";

type Option = { id: string; kind: "meetup" | "courier"; label: string; fee: string };
/** One choice (ADR-220) with what is left of it (null: no limit). */
type Choice = { id: string; label: string; price: string; left: number | null };
/** A discount code the server priced for this exact order (ADR-221). */
type Applied = { code: string; off: string; percent: number | null; total: string; listTotal: string; key: string };
type Props = {
  handle: string; name: string; blockId: string; title: string; description: string; photo: string | null; price: string; maxPerOrder: number; left: number | null;
  delivery: Option[]; signedIn: boolean;
  /** The item's choices; empty when it has none. */
  variants?: Choice[];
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
export function ShopCheckout({ asset, handle, name, blockId, title, description, photo, price, maxPerOrder, left, inCheckout = 0, delivery, signedIn, hasPocket = true, isCreator, settings, rpId, lightning = false, lightningMin = null, variants = [] }: Props) {
  const router = useRouter();
  const back = `/${handle}/shop?b=${blockId}`;
  // How many, how to get it and the note or address are kept while the fan signs up or opens a
  // pocket and comes back (ADR-171). Only in this tab's storage; the address never leaves the browser until paid.
  const [draft, setDraft, clearDraft] = useDraft(`shop:${blockId}`, { quantity: "", choice: "", note: "", variant: "" });
  // A choice that sold out since the draft was kept isn't picked for the buyer.
  const variant = variants.find((v) => v.id === draft.variant && v.left !== 0) ?? variants.find((v) => v.left !== 0) ?? null;
  const setVariant = (id: string) => setDraft({ variant: id });
  const itemLeft = variants.length > 0 ? (variant ? variant.left : 0) : left;
  const most = Math.max(0, Math.min(maxPerOrder, itemLeft ?? maxPerOrder));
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
  const unit = BigInt(variant?.price ?? price);
  const listTotal = unit * BigInt(quantity) + BigInt(option?.fee ?? "0");
  // The code as last priced by the server for exactly this order; a change re-prices it below.
  const orderKey = `${variant?.id ?? ""}|${quantity}|${choice}`;
  const [codeOpen, setCodeOpen] = useState(false);
  const [codeText, setCodeText] = useState("");
  const [applied, setApplied] = useState<Applied | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  const current = applied && applied.key === orderKey ? applied : null;
  const total = current ? BigInt(current.total) : listTotal;
  /** What the seller keeps and Tsunagu's fee, shown as on every pay sheet (fan audit C-10). */
  const split = total > 0n ? platformFee(total, settings.platformFeeBasisPoints) : null;
  const needsAddress = option?.kind === "courier";
  const soldOut = variants.length > 0 ? variants.every((v) => v.left === 0) : left === 0;

  async function priceCode(code: string, key: string): Promise<void> {
    setCodeBusy(true); setCodeError(null);
    try {
      const r = await fetch(`/api/shop/${blockId}/quote`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ quantity, deliveryId: choice, variantId: variant?.id ?? null, code }) });
      const j = (await r.json().catch(() => ({}))) as { total?: string; listTotal?: string; discount?: { code: string; off: string; percent: number | null } | null; error?: string };
      if (!r.ok || !j.total || !j.listTotal || !j.discount) { setApplied(null); setCodeError(j.error ?? "That code couldn't be checked. Try again, or pay without it."); return; }
      setApplied({ code: j.discount.code, off: j.discount.off, percent: j.discount.percent, total: j.total, listTotal: j.listTotal, key });
    } catch {
      setApplied(null); setCodeError("That code couldn't be checked. Try again, or pay without it.");
    } finally { setCodeBusy(false); }
  }
  // Quantity, choice or delivery changed after a code was applied: price the code again for the new order.
  useEffect(() => {
    if (applied && applied.key !== orderKey && !codeBusy) void priceCode(applied.code, orderKey);
  }, [orderKey]);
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
    setWithLightning({ kind: "shop", blockId, quantity, deliveryId: choice, contact: contact.trim(), ...(note.trim() ? { note: note.trim() } : {}),
      ...(variant ? { variantId: variant.id } : {}), ...(current ? { code: current.code } : {}) });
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
        body: JSON.stringify({ quantity, deliveryId: choice, note: note.trim(), ...(variant ? { variantId: variant.id } : {}), ...(current ? { code: current.code } : {}) }),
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
        <span className="sub">{fmt(unit)} each{itemLeft !== null ? ` · ${itemLeft === 0 ? "sold out" : `${itemLeft} left${variant ? ` in ${variant.label}` : ""}`}` : ""}</span>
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
          {variants.length > 0 && (
            <div role="radiogroup" aria-label="Which one" className="variant-picker" data-testid="variant-picker">
              {variants.map((v) => (
                <button key={v.id} type="button" role="radio" aria-checked={variant?.id === v.id} className="variant-chip press" disabled={v.left === 0 || Boolean(withLightning)}
                  onClick={() => setVariant(v.id)} data-testid="variant-choice">
                  <strong>{v.label}</strong>
                  <span className="sub">{v.left === 0 ? "Sold out" : fmt(BigInt(v.price))}{v.left !== null && v.left > 0 && v.left <= 5 ? ` · ${v.left} left` : ""}</span>
                </button>
              ))}
            </div>
          )}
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
          {!codeOpen && !current ? (
            <button type="button" className="see-all code-toggle" onClick={() => setCodeOpen(true)} disabled={Boolean(withLightning)} data-testid="code-open">Have a discount code?</button>
          ) : (
            <div className="code-row">
              <label className="form-field" style={{ flex: 1 }}><span>Discount code</span>
                <input value={current ? current.code : codeText} readOnly={Boolean(current) || Boolean(withLightning)} maxLength={20} autoCapitalize="characters" autoComplete="off" spellCheck={false}
                  onChange={(e) => { setCodeText(e.target.value); setCodeError(null); }} data-testid="code-input" /></label>
              {current
                ? <button type="button" className="btn second plain small" disabled={Boolean(withLightning)} onClick={() => { setApplied(null); setCodeText(""); }} data-testid="code-remove">Remove</button>
                : <button type="button" className="btn second small" disabled={codeBusy || codeText.trim().length < 3} onClick={() => void priceCode(codeText, orderKey)} data-testid="code-apply">{codeBusy ? "Checking…" : "Apply"}</button>}
            </div>
          )}
          {codeError && <p className="alert" role="alert" data-testid="code-error" style={{ margin: 0 }}>{codeError}</p>}
          {/* The same summary as every pay sheet (fan audit C-10), with the shop's own lines above the fee. */}
          <div className="breakdown pay-footer">
            <div className="kv"><span>{quantity} × {variant ? `${variant.label} · ` : ""}{fmt(unit)}</span><span>{fmt(unit * BigInt(quantity))}</span></div>
            {option && option.kind === "courier" && <div className="kv"><span>Delivery</span><span>{fmt(BigInt(option.fee))}</span></div>}
            {current && <div className="kv" data-testid="code-line"><span>Code {current.code}{current.percent !== null ? ` · ${current.percent}% off the items` : " · off the items"}</span><span>−{fmt(BigInt(current.off))}</span></div>}
            {split && <>
              <div className="kv"><span>{name} gets</span><span>{fmt(split.payeeAmount)}</span></div>
              <div className="kv"><span>Tsunagu fee ({settings.platformFeeBasisPoints / 100}%)</span><span>{fmt(split.fee)}</span></div>
            </>}
            <hr />
            <div className="kv"><strong>You pay</strong><span><strong data-testid="shop-total">{fmt(total)}</strong><LocalPrice shannons={total} asset={asset} /></span></div>
          </div>
          {signedIn && hasPocket && !withLightning && !isCreator && <PayingFrom asset={asset} />}
          {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
          {error && (isNoPocket(error) ? <SetUpPocket back={back} label="Set up my pocket" /> : <div className="alert" role="alert">{error}</div>)}
          {withLightning ? (
            <LightningCheckout name={name} what={`${title}${variant ? ` (${variant.label})` : ""} × ${quantity}`} request={withLightning} onBack={() => setWithLightning(null)} onPaid={() => router.refresh()}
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
