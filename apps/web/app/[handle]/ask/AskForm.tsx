"use client";

import { BRIEF_MAX, formatAmount, QUESTION_MAX, validateBrief, type AssetId, type RequestKind } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { joinGroupOrder, payingChannel } from "@/lib/group-order-client";
import { getPocket, pocketNow, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { PaymentFailed } from "../../_ui/PaymentFailed";
import { LocalPrice } from "../../_ui/LocalPrice";
import { COMES_BACK } from "../../_ui/reassure";
import { PayFooter } from "../../_ui/PayFooter";
import { LocalTime } from "../../_ui/LocalTime";
import { Svg } from "../../_ui/Svg";
import { ICONS as JOIN } from "../../_boards/V3Join";
import { friendlyError, PersonError } from "@/lib/person-error";
import { isNoPocket, NoPocketError } from "@/lib/no-pocket";
import { SetUpPocket } from "../../_ui/SetUpPocket";
import { useDraft } from "../../_ui/useDraft";

const CLOSE = JOIN[2];
/** Held, paid when answered, comes back: the lock, check and return icons of the join sheet. */
const ASK = [JOIN[5], JOIN[6], JOIN[7]] as const;

type Props = {
  handle: string; name: string; blockId: string; title: string; price: string; asset: AssetId; days: number;
  kind: RequestKind; sessionMinutes: number; slots: string[];
  signedIn: boolean;
  /** Signed in with a pocket somewhere: without one, setting it up is the main action (F-3). */
  hasPocket?: boolean; isCreator: boolean; settings: PocketSettings; rpId: string;
};

/**
 * Ask, then hold the price (F_Ask). The question is saved first; then the asker's pocket makes the
 * secret and holds the money against it. Nothing reaches the creator until she answers.
 */
export function AskForm({ handle, name, blockId, title, price, asset, days, kind, sessionMinutes, slots, signedIn, hasPocket = true, isCreator, settings, rpId }: Props) {
  const router = useRouter();
  // What the fan wrote is kept while they sign up or open a pocket and come back (ADR-171).
  const [draft, setDraft, clearDraft] = useDraft(`ask:${blockId}`, { question: "" });
  const question = draft.question;
  const setQuestion = (q: string) => setDraft({ question: q });
  const back = `/${handle}/ask?b=${blockId}`;
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The hold didn't reach the creator (the hub read it as failed): the F_Failed screen. */
  const [failed, setFailed] = useState<{ pocketNow: bigint | null } | null>(null);
  /** The request this form saved, until money is held for it: trying again holds it, not a new one. */
  const saved = useRef<{ askId: string; campaignId: string; question: string; slotAt: string | null } | null>(null);
  const cost = formatAmount(BigInt(price), asset);
  const [slotAt, setSlotAt] = useState<string | null>(null);
  const check = validateBrief(kind, question);
  const ready = check.ok && (kind !== "booking" || slotAt !== null);
  const max = kind === "commission" ? BRIEF_MAX : QUESTION_MAX;
  const words = kind === "booking"
    ? { field: "Anything to know before? (optional)", sending: "Booking your time…", lead: `A ${sessionMinutes}-minute session with ${name}. ${cost}.`, button: `Hold ${cost} and book`, paidWhen: `${name} is paid once the session has happened.`, back: `It has to happen and be marked done within a day. ${COMES_BACK}` }
    : kind === "commission"
      ? { field: "Describe what you'd like", sending: "Sending your request…", lead: `${name} makes it and delivers it here. ${cost}.`, button: `Hold ${cost} and request`, paidWhen: `${name} is paid only on delivery.`, back: `${name} has ${days} day${days === 1 ? "" : "s"} to deliver. ${COMES_BACK}` }
      : { field: "Your question", sending: "Sending your question…", lead: `${name} replies in writing. ${cost} a question.`, button: `Hold ${cost} and ask`, paidWhen: `${name} is paid only after answering.`, back: `${name} has ${days} day${days === 1 ? "" : "s"} to answer. ${COMES_BACK}` };

  async function handleAsk() {
    // A request saved by an earlier try whose hold didn't happen is held again, not asked twice;
    // a changed question or time is a new request.
    const earlier = saved.current;
    const retrying = earlier && earlier.question === question && earlier.slotAt === slotAt ? earlier : null;
    if (!retrying && !check.ok) { setError(check.reason); return; }
    if (!retrying && kind === "booking" && !slotAt) { setError("Pick a time"); return; }
    setError(null);
    setFailed(null);
    try {
      setStep("Unlocking your pocket: approve with your face, fingerprint or screen lock…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new NoPocketError();
      // Held from the pocket's channel in the block's asset, which must have enough in it.
      const channel = payingChannel(pocket, asset);
      const have = (await pocket.channel(channel))?.state?.state_name === "ChannelReady" ? ((await pocket.balance(channel))?.spendable ?? 0n) : 0n;
      if (have < BigInt(price)) throw new PersonError(`Your pocket has ${formatAmount(have, asset)}; this needs ${cost}. ${asset === "ckb" ? "Add money" : "Add RUSD"} first.`);
      let request = retrying;
      if (!request) {
        setStep(words.sending);
        const r = await fetch("/api/asks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle, blockId, question, ...(slotAt ? { slotAt } : {}) }) });
        const j = (await r.json().catch(() => ({}))) as { askId?: string; campaignId?: string; error?: string };
        if (!r.ok || !j.askId || !j.campaignId) throw new PersonError(j.error ?? "Your request couldn't be sent. Nothing was taken.");
        request = { askId: j.askId, campaignId: j.campaignId, question, slotAt };
        saved.current = request;
      }
      setStep(`Holding ${cost} for ${name}…`);
      const held = await joinGroupOrder(pocket, request.campaignId);
      if (held.status === "failed" || held.status === "refunded" || held.status === "expired") {
        setStep(null);
        setFailed({ pocketNow: await pocketNow(pocket, asset) });
        return;
      }
      saved.current = null;
      clearDraft();
      router.push(`/asks/${request.askId}`);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  if (failed) {
    const verb = kind === "booking" ? "book" : kind === "commission" ? "request" : "ask";
    return <PaymentFailed name={name} handle={handle} amount={cost} pocketNow={failed.pocketNow === null ? null : formatAmount(failed.pocketNow, asset)}
      retryLabel={`Try again: hold ${cost} and ${verb}`} onRetry={() => { void handleAsk(); }} testId="ask-failed" />;
  }

  return (
    <>
      <Link href={`/${handle}`} aria-label={`Close and go back to ${name}'s page`} className="round-btn press sheet-close"><Svg svg={CLOSE} /></Link>
      <div className="sheet-title">
        <h1 className="display">{title}</h1>
        <p>{words.lead}<LocalPrice shannons={price} asset={asset} /></p>
      </div>
      {kind === "booking" && (
        <fieldset className="form-field">
          <legend>Pick a time (yours)</legend>
          {slots.length === 0 ? <p className="hint" data-testid="no-slots">No times free right now. Check back soon.</p> : (
            <div className="slot-grid" role="group" aria-label="Times">
              {slots.map((s) => (
                <button key={s} type="button" className="amount press" aria-pressed={slotAt === s} onClick={() => setSlotAt(s)}><LocalTime iso={s} /></button>
              ))}
            </div>
          )}
        </fieldset>
      )}
      <label className="form-field">
        <span className="kv" style={{ paddingRight: 4 }}><span>{words.field}</span><span className="sub">{[...question].length} / {max}</span></span>
        <textarea className="note" rows={kind === "commission" ? 5 : 3} maxLength={max} value={question} onChange={(e) => setQuestion(e.target.value)} />
      </label>
      <div className="how-list">
        <ol>
          <li><span className="dot-icon yuzu"><Svg svg={ASK[0]} /></span><span>Held now. Set aside, not sent to {name}.</span></li>
          <li><span className="dot-icon matcha"><Svg svg={ASK[1]} /></span><span>{words.paidWhen}</span></li>
          <li><span className="dot-icon fuji"><Svg svg={ASK[2]} /></span><span>{words.back}</span></li>
        </ol>
      </div>
      {!isCreator && <PayFooter payee={name} amount={BigInt(price)} asset={asset} feeBasisPoints={settings.platformFeeBasisPoints} held payingFrom={signedIn && hasPocket} />}
      {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {error && (isNoPocket(error) ? <SetUpPocket back={back} label="Set up my pocket" /> : <div className="alert" role="alert">{error}</div>)}
      {isCreator ? <p className="hint">This is your own page.</p>
        : signedIn && !hasPocket ? <SetUpPocket asButton back={back} label={`Set up my pocket to ${kind === "booking" ? "book" : kind === "commission" ? "request" : "ask"}`} />
        : !signedIn ? <Link href={`/start?next=${encodeURIComponent(back)}`} className="btn">Get a Tsunagu pocket to {kind === "booking" ? "book" : kind === "commission" ? "request" : "ask"}</Link>
        : <button type="button" className="btn" disabled={Boolean(step) || !ready} onClick={handleAsk}><Svg svg={ASK[0]} />{words.button}</button>}
    </>
  );
}
