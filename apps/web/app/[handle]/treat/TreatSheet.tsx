"use client";

import { ASSET_INFO, formatAmount, formatBalance, roundUpToCent, formatLocalMinor, formatLocalMoney, formatPrice, formatPriceUnits, parseCkb, platformFee, TIP_MAX, TIP_MIN, type AssetId } from "@tsunagu/core";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { AssetChoice, Pocket } from "@tsunagu/pocket";
import { assetChoice, getPocket, pocketNow, requestStatus, tip, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { PaymentFailed } from "../../_ui/PaymentFailed";
import { Svg } from "../../_ui/Svg";
import { LocalTime } from "../../_ui/LocalTime";
import { LocalPrice } from "../../_ui/LocalPrice";
import { LightningCheckout } from "../../_ui/LightningCheckout";
import { PaidKnot } from "../../_ui/PaidKnot";
import { belowLightningFloor, lightningFloorLine } from "../../_ui/lightningFloor";
import { friendlyError } from "@/lib/person-error";
import { isNoPocket, NoPocketError } from "@/lib/no-pocket";
import { SetUpPocket } from "../../_ui/SetUpPocket";
import { useDraft } from "../../_ui/useDraft";

type State =
  | { kind: "idle" }
  | { kind: "working"; step: string }
  | { kind: "waiting"; returnsAt: string | null }
  | { kind: "paid"; receipt: string | null }
  | { kind: "returned"; pocketNow: bigint | null }
  | { kind: "not-enough"; have: bigint }
  | { kind: "error"; message: string }
  /** Paying with Bitcoin Lightning instead of a pocket (PLAN 10.1). */
  | { kind: "lightning" };

const POLL_MS = 3000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The tip jar as the creator set it up (amounts as decimal shannon strings). */
export interface TipJar { id: string; title: string; amounts: string[]; anyAmount: boolean; messages: boolean; thankYou: string; asset: AssetId;
  /** The creator's own prices when she set them in her money (minor units, in the order of `amounts`). */
  local?: { currency: string; minor: string[] } }

type Props = { handle: string; name: string; jar: TipJar; settings: PocketSettings; rpId: string; closeIcon: string; heartIcon: string;
  /** A visitor who isn't signed in is shown how to get a pocket, as the shop and audio pages do (QA area C, finding 2). */
  signedIn: boolean;
  /** Signed in with a pocket somewhere: without one, setting it up is the sheet's main action (F-3). */
  hasPocket?: boolean;
  /** The creator can receive Lightning payments now: anyone may pay from a Lightning wallet, no sign-up. */
  lightning?: boolean;
  /**
   * Opened as `?pay=lightning` (the guided start sends people with no CKB here, PLAN 10.2): Lightning
   * is the way to pay, first and alone; paying from a pocket is one tap away.
   */
  lightningFirst?: boolean;
  /** The smallest treat Lightning is offered for (ADR-112), in the jar's units; null when it couldn't be priced. */
  lightningMin?: string | null };

/** Typed amount → shannons, or null when it is not a valid amount for a tip. */
function typedAmount(text: string): bigint | null {
  try {
    const v = parseCkb(text);
    return v >= TIP_MIN && v <= TIP_MAX ? v : null;
  } catch {
    return null;
  }
}

/** Choose an amount, add a note, pay from the visitor's own pocket, then confirm with the server. */
export function TreatSheet({ handle, name, jar, settings, rpId, closeIcon, heartIcon, signedIn, hasPocket = true, lightning = false, lightningFirst = false, lightningMin = null }: Props) {
  const fmt = (v: bigint): string => formatAmount(v, jar.asset);
  const sym = ASSET_INFO[jar.asset].symbol;
  const offered = jar.amounts.map((a) => BigInt(a));
  // The creator's own prices in her money ("₱5.00 · ₱20.00"), when she set them that way.
  const local = jar.local;
  const localPrices = local ? local.minor.map((m) => formatLocalMoney(Number(formatLocalMinor(BigInt(m), local.currency)), local.currency, "en-US")).join(" · ") : null;
  // Opened to pay with Lightning: the smallest offered amount Lightning is offered for, when the jar has one.
  const firstLightning = lightningFirst && lightning ? offered.find((a) => !belowLightningFloor(a, lightningMin)) : undefined;
  const back = `/${handle}/treat?b=${jar.id}`;
  // What the fan picked and typed, kept while they sign up or open a pocket and come back (ADR-171).
  const fallbackPick = firstLightning ?? offered[Math.min(1, offered.length - 1)];
  const [draft, setDraft, clearDraft] = useDraft(`treat:${jar.id}`, { picked: fallbackPick === undefined ? "own" : fallbackPick.toString(), own: "", note: "", anonymous: "", privateNote: "" });
  const drafted: bigint | "own" = draft.picked === "own" ? "own" : offered.find((a) => a.toString() === draft.picked) ?? fallbackPick ?? "own";
  // Sent here to pay with Lightning: an amount kept from an earlier visit that Lightning isn't offered
  // for gives way to the smallest one it is, or the page would open on a choice its only button refuses.
  const picked: bigint | "own" = firstLightning !== undefined && drafted !== "own" && belowLightningFloor(drafted, lightningMin) ? firstLightning : drafted;
  const setPicked = (p: bigint | "own") => setDraft({ picked: p === "own" ? "own" : p.toString() });
  const own = draft.own;
  const setOwn = (v: string) => setDraft({ own: v });
  const note = draft.note;
  const setNote = (v: string) => setDraft({ note: v });
  // The fan's choices on privacy (ADR-195, from the features work) are kept with the rest of the draft.
  const anonymous = draft.anonymous === "yes";
  const setAnonymous = (on: boolean) => setDraft({ anonymous: on ? "yes" : "" });
  const privateNote = draft.privateNote === "yes";
  const setPrivateNote = (on: boolean) => setDraft({ privateNote: on ? "yes" : "" });
  const ownAmount = typedAmount(own);
  const amount = picked === "own" ? (ownAmount ?? 0n) : picked;
  // Below the floor the bridge's fee would be most of the treat: Lightning steps aside for this amount.
  const lightningTooSmall = lightning && amount > 0n && belowLightningFloor(amount, lightningMin);
  const [state, setState] = useState<State>({ kind: "idle" });
  /** Lightning chosen up front (`?pay=lightning`) and the creator can take it: the pocket option steps back. */
  const [onlyLightning, setOnlyLightning] = useState(lightningFirst && lightning);
  const { fee, payeeAmount } = amount > 0n ? platformFee(amount, settings.platformFeeBasisPoints) : { fee: 0n, payeeAmount: 0n };
  const busy = state.kind === "working";
  // Stop following the payment when the visitor leaves; the pocket resumes on its next open.
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  /**
   * After the money leaves the pocket, follow the payment until it is final: keep signing (the
   * hub needs our signatures to finish it) and read the server's status, which records receipts.
   */
  async function followUntilFinal(pocket: Pocket, id: string, paymentHash: string, asset: AssetChoice) {
    while (alive.current) {
      const s = await requestStatus(id).catch(() => null);
      if (s?.status === "paid") { clearDraft(); setState({ kind: "paid", receipt: s.receipt }); return; }
      if (s?.status === "refunded" || s?.status === "failed" || s?.status === "expired") { setState({ kind: "returned", pocketNow: await pocketNow(pocket, asset) }); return; }
      if (s?.status === "waiting") setState({ kind: "waiting", returnsAt: s.returnsAt });
      await pocket.follow(paymentHash, POLL_MS).catch(() => undefined);
      await sleep(250);
    }
  }

  async function handleSend() {
    try {
      setState({ kind: "working", step: "Unlocking your pocket: approve with your face, fingerprint or screen lock…" });
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new NoPocketError();
      // A RUSD jar is paid from the pocket's RUSD, and its balance is what counts.
      const asset = assetChoice(settings, jar.asset);
      const open = asset === "ckb" || (await pocket.channel(asset))?.state?.state_name === "ChannelReady";
      const have = open ? ((await pocket.balance(asset))?.spendable ?? 0n) : 0n;
      if (have < amount) { setState({ kind: "not-enough", have }); return; }
      setState({ kind: "working", step: `Sending to ${name}…` });
      const { id, paymentHash, status } = await tip(pocket, handle, jar.id, amount, jar.messages ? note : "", asset, { private: privateNote, anonymous });
      if (status === "Failed") { setState({ kind: "returned", pocketNow: await pocketNow(pocket, asset) }); return; }
      setState({ kind: "working", step: "Confirming…" });
      await followUntilFinal(pocket, id, paymentHash, asset);
    } catch (e) {
      setState({ kind: "error", message: friendlyError(e) });
    }
  }

  const close = (
    <Link href={`/${handle}`} aria-label={`Close and go back to ${name}'s page`} className="round-btn press sheet-close"><Svg svg={closeIcon} /></Link>
  );

  if (state.kind === "lightning") {
    return (
      <>
        {close}
        <div className="sheet-title">
          <h1 className="display">{jar.title}</h1>
          <p>A {formatPrice(amount, jar.asset)} treat for {name}, paid from your Lightning wallet.</p>
        </div>
        <LightningCheckout name={name} what={`a ${formatPrice(amount, jar.asset)} treat`} onBack={() => setState({ kind: "idle" })}
          request={{ kind: "tip", handle, blockId: jar.id, price: amount.toString(), asset: jar.asset, ...(jar.messages && note.trim() ? { message: note.trim() } : {}) }}
          paidExtra={jar.thankYou ? <p className="thank-you" data-testid="thank-you">&ldquo;{jar.thankYou}&rdquo; <span>— {name}</span></p> : undefined} />
      </>
    );
  }

  if (state.kind === "waiting") {
    return (
      <>
        {close}
        <div className="sheet-title" data-testid="tip-waiting">
          <span className="pill wait">Waiting <span lang="ja">待ち</span></span>
          <h1 className="display">Waiting for {name} to come online</h1>
          <p>Your {fmt(amount)} treat is safely on its way. {name}&apos;s app has to be open to accept it.</p>
        </div>
        <div className="card">
          <div className="kv"><span>If not accepted by</span><strong>{state.returnsAt ? <LocalTime iso={new Date(state.returnsAt).toISOString()} /> : "its time limit"}</strong></div>
          <p className="lead" style={{ color: "var(--sub)" }}>If {name} doesn&apos;t come online in time, it is released back to you, and your pocket takes it in while Tsunagu is open. Nothing is lost. It turns Paid here the moment {name} accepts, and you can follow it under Held and on its way on your Home.</p>
        </div>
        <Link href={`/${handle}`} className="btn second">Back to {name}&apos;s page</Link>
      </>
    );
  }

  if (state.kind === "returned") {
    // The hub read the payment as failed or returned: it is final, so a new try can't pay twice.
    return (
      <PaymentFailed name={name} handle={handle} amount={fmt(amount)} pocketNow={state.pocketNow === null ? null : fmt(state.pocketNow)}
        retryLabel={`Try again: send ${fmt(amount)}`} onRetry={() => { void handleSend(); }} testId="tip-returned" />
    );
  }

  if (state.kind === "not-enough") {
    return (
      <>
        {close}
        <div className="sheet-title" data-testid="tip-not-enough">
          <span lang="ja" className="pill no">あと少し</span>
          <h1 className="display">You need {formatBalance(ASSET_INFO[jar.asset].decimals === 8 ? roundUpToCent(amount - state.have) : amount - state.have, jar.asset)} more</h1>
          <p>Your pocket has {formatBalance(state.have, jar.asset)} ready to spend. Nothing was sent.</p>
        </div>
        <Link href={jar.asset === "ckb" ? "/pocket/add" : "/pocket"} className="btn">{jar.asset === "ckb" ? "Add money to my pocket" : `Add ${sym} to my pocket`}</Link>
        <button type="button" className="btn second" onClick={() => setState({ kind: "idle" })}>Choose a smaller treat</button>
      </>
    );
  }

  if (state.kind === "paid") {
    return (
      <>
        {close}
        <div className="sheet-title" data-testid="tip-paid">
          <PaidKnot label={`Paid: your treat is tied to ${name}`} />
          <h1 className="display">Treat sent!</h1>
          <p>{fmt(amount)} reached {name}.</p>
          {jar.thankYou && <p className="thank-you" data-testid="thank-you">&ldquo;{jar.thankYou}&rdquo; <span>— {name}</span></p>}
        </div>
        {state.receipt
          ? <Link href={`/r/${state.receipt}`} className="btn">See the receipt</Link>
          : <p className="hint">Your receipt is on its way. It appears in your pocket shortly.</p>}
        <Link href={`/${handle}`} className="btn second">Back to {name}&apos;s page</Link>
      </>
    );
  }

  return (
    <>
      {close}
      <div className="sheet-title">
        <h1 className="display">{jar.title}</h1>
        <p>Usually reaches {name} in seconds.</p>
      </div>
      {offered.length > 0 && (
        <div role="group" aria-label="Treat amount" className="amount-grid" style={{ gridTemplateColumns: `repeat(${offered.length}, minmax(0, 1fr))` }}>
          {offered.map((a) => (
            <button key={a.toString()} type="button" aria-pressed={picked === a} className="amount press stacked" disabled={busy} data-amount={a.toString()} aria-label={`${formatPriceUnits(a).text} ${sym}`}
              onClick={() => { setPicked(a); setOwn(""); }}><span className="amount-figure">{formatPriceUnits(a).text}</span> <span className="amount-unit">{sym}</span><LocalPrice shannons={a} asset={jar.asset} /></button>
          ))}
        </div>
      )}
      {localPrices && offered.length > 0 && (
        <p className="hint" data-testid="treat-local-prices" style={{ marginTop: -4 }}>
          {name} prices these at {localPrices}, in {sym} at today&apos;s rate. You pay the exact amount below.
        </p>
      )}
      {jar.anyAmount && (
        <div className={`own-amount${picked === "own" ? " on" : ""}`}>
          <label htmlFor="own-amount">Or your own amount</label>
          <div className="field-row">
            <input id="own-amount" inputMode="decimal" autoComplete="off" placeholder="e.g. 25" value={own} disabled={busy}
              onFocus={() => { if (own.trim()) setPicked("own"); }} onChange={(e) => { setOwn(e.target.value); setPicked("own"); }} />
            <span>{sym}</span>
          </div>
          {picked === "own" && own !== "" && !ownAmount && <span className="field-note" role="alert">Between 1 and 100,000 {sym}, up to 8 decimals.</span>}
        </div>
      )}
      {jar.messages && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label htmlFor="treat-note" style={{ fontSize: 13, fontWeight: 900, paddingLeft: 4 }}>Say something nice (optional)</label>
          <textarea id="treat-note" className="note" rows={2} maxLength={280} value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} />
          <label className="check-row" style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, fontWeight: 700 }}>
            <input type="checkbox" checked={privateNote} disabled={busy} onChange={(e) => setPrivateNote(e.target.checked)} data-testid="treat-private" />Only {name} sees my note</label>
        </div>
      )}
      {!onlyLightning && (
        <label className="check-row" style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, fontWeight: 700 }}>
          <input type="checkbox" checked={anonymous} disabled={busy} onChange={(e) => setAnonymous(e.target.checked)} data-testid="treat-anonymous" />Send without my name on the wall and receipt</label>
      )}
      {onlyLightning ? (
        // Over Lightning the treat is paid in sats at today's rate and the creator gets all of it;
        // the bridge's fee is added on top, shown exactly on the next screen before anything is paid.
        <div className="breakdown" data-testid="treat-ln-note">
          <div><span>{name} gets</span><strong>{fmt(amount)}<LocalPrice shannons={amount} asset={jar.asset} /></strong></div>
          <p className="sub" style={{ margin: 0 }}>Paid in sats at today&apos;s Bitcoin rate, plus the Lightning bridge&apos;s fee. The next screen shows the exact sats, fee included, before you pay.</p>
        </div>
      ) : (
      <div className="breakdown">
        <div><span>{name} gets</span><strong>{fmt(payeeAmount)}</strong></div>
        <div><span>Tsunagu fee ({settings.platformFeeBasisPoints / 100}%)</span><strong>{fmt(fee)}</strong></div>
        <hr />
        <div><strong>You pay</strong><span className="display" style={{ fontSize: 15 }}>{fmt(amount)}<LocalPrice shannons={amount} asset={jar.asset} /></span></div>
      </div>
      )}
      {state.kind === "working" && <p className="hint" role="status" aria-live="polite">{state.step}</p>}
      {state.kind === "error" && (isNoPocket(state.message)
        ? <SetUpPocket back={back} label="Set up my pocket" />
        : <div className="alert" role="alert">{state.message}</div>)}
      {lightningFirst && !lightning && (
        <div className="alert" role="alert" data-testid="ln-unavailable">{name} can&apos;t take Lightning payments right now. Nothing was taken. You can send a treat from a Tsunagu pocket instead.</div>
      )}
      {onlyLightning ? null : signedIn && !hasPocket ? (
        <SetUpPocket asButton back={back} label={amount > 0n ? `Set up my pocket to send ${formatPrice(amount, jar.asset)}` : "Set up my pocket"} />
      ) : signedIn ? (
        <button type="button" className="btn" onClick={handleSend} disabled={busy || amount === 0n}>
          <Svg svg={heartIcon} />{amount > 0n ? `Send ${formatPrice(amount, jar.asset)} treat` : "Choose an amount"}
        </button>
      ) : !lightning ? <Link href={`/start?next=${encodeURIComponent(back)}`} className="btn"><Svg svg={heartIcon} />Get a pocket to send a treat</Link> : null}
      {lightning && (
        <>
          {signedIn && !onlyLightning && <span className="ln-or" aria-hidden="true">or</span>}
          <button type="button" className="btn lightning" data-testid="pay-lightning" data-min={lightningMin ?? undefined} onClick={() => setState({ kind: "lightning" })} disabled={busy || amount === 0n || lightningTooSmall}>
            <span className="bolt" aria-hidden="true">⚡</span>{amount > 0n ? `Pay ${formatPrice(amount, jar.asset)} with Lightning` : "Pay with Lightning"}
          </button>
          {lightningTooSmall && lightningMin && <p className="hint" data-testid="ln-floor" data-min={lightningMin}>{lightningFloorLine(BigInt(lightningMin), jar.asset)}</p>}
          <p className="hint" style={{ marginTop: -2 }}>From any Bitcoin Lightning wallet: no sign-up, no pocket.
            {onlyLightning
              ? <> <button type="button" className="link-button" data-testid="pay-from-pocket" onClick={() => setOnlyLightning(false)}>Pay from a Tsunagu pocket instead</button></>
              : !signedIn && <> Or <Link href={`/start?next=${encodeURIComponent(back)}`}>get a pocket</Link> to pay in {sym}.</>}</p>
        </>
      )}
      {jar.messages && <p className="hint" style={{ marginTop: -2 }} data-testid="treat-wall-line">{privateNote
        ? `Only ${name} sees your note.`
        : anonymous ? `Your note goes on ${name}'s thank-you wall without your name.`
        : signedIn ? `Your name, amount and note go on ${name}'s thank-you wall.` : `Your note goes on ${name}'s thank-you wall.`}</p>}
    </>
  );
}
