"use client";

import { ANSWER_MAX, formatAmount, platformFee, UNLOCK_MAX_BYTES, validateAnswer } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AskView } from "@/lib/asks";
import { creatorContentKey, openDelivery, uploadDelivery, wrapForAsker } from "@/lib/commission-client";
import { closeGroupOrder, confirmGroupOrder, joinGroupOrder } from "@/lib/group-order-client";
import { friendlyError, getPocket, requestStatus, spendable, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { LocalTime } from "../../_ui/LocalTime";
import { PaymentFailed } from "../../_ui/PaymentFailed";
import { Scene, TitleScene } from "../../_ui/Scene";
import { Svg } from "../../_ui/Svg";
import { FilePicker } from "../../_ui/FilePicker";
import { Countdown } from "./Countdown";
import { PersonError } from "@/lib/person-error";

const HOW = {
  paid: '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
  back: '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/></svg>',
};

/** The asker's scenes: held (F_AskHeld), answered (F_AskAnswered), money back (F_AskRefunded). */
const SCENES = {
  held: { height: 262, bg: "var(--yuzu-light)", patternArt: "/art/boardfaskheld-1.svg", art: "/art/boardfaskheld-2.svg", tate: "回答待ち", seal: { en: "Held", ja: "預かり" } },
  answered: { height: 238, bg: "var(--sakura-light)", patternArt: "/art/boardfaskanswered-1.svg", art: "/art/boardfaskanswered-2.svg", tate: "回答", seal: { en: "Paid", ja: "支払済" } },
  refunded: { height: 258, bg: "var(--fuji-light)", pattern: "/art/boardfaskrefunded-bg.svg", art: "/art/boardfaskrefunded-1.svg", tate: "返金", seal: { en: "Refunded", ja: "返金済" } },
} as const;

/** How long the creator's open pocket waits for money that was on its way to arrive. */
const RECEIVE_LIMIT_MS = 120_000;

const when = (iso: string) => <LocalTime iso={iso} />;

/** Words for each kind of request, so one screen serves questions, commissions and bookings. */
const WORDS = {
  question: { thing: "question", asked: "asked", delivered: "answered", deliverVerb: "Send answer", field: "Your answer" },
  commission: { thing: "commission", asked: "asked for", delivered: "delivered", deliverVerb: "Deliver", field: "A message with your piece" },
  booking: { thing: "booking", asked: "booked", delivered: "held the session", deliverVerb: "Mark session done", field: "A note after the session (optional)" },
} as const;

/** The request and its money state; the creator delivers here and is paid in the same step. */
export function AskThread({ view, role, hasTreat, settings, rpId, feedback = null, blocked = false }: { view: AskView; role: "asker" | "creator"; hasTreat: boolean; settings: PocketSettings; rpId: string;
  /** The asker's own say on a delivered request (ADR-226), or null. */ feedback?: boolean | null;
  /** The creator has blocked this asker from more requests (ADR-226). */ blocked?: boolean }) {
  const router = useRouter();
  const [answer, setAnswer] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ url: string; fileName: string } | null>(null);
  const price = formatAmount(BigInt(view.price), view.assetId);
  // What reaches the creator: the price less Tsunagu's fee, as on every other payment.
  const received = BigInt(view.price) > 0n ? formatAmount(platformFee(BigInt(view.price), settings.platformFeeBasisPoints).payeeAmount, view.assetId) : price;
  const w = WORDS[view.kind];
  const other = role === "creator" ? view.askerName : view.creatorName;
  // A booking's note is optional; a question or commission needs words.
  const check = view.kind === "booking" && !answer.trim() ? { ok: true as const } : validateAnswer(answer);
  const sessionStarted = view.kind !== "booking" || (view.slotAt !== null && Date.parse(view.slotAt) <= Date.now());
  const open = view.state === "held" || view.state === "waiting";
  const [said, setSaid] = useState<boolean | null>(feedback);
  const [isBlocked, setIsBlocked] = useState(blocked);

  async function handleFeedback(helpful: boolean) {
    setError(null);
    const r = await fetch(`/api/asks/${view.id}/feedback`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ helpful }) });
    if (!r.ok) { setError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "That didn't save. Try again."); return; }
    setSaid(helpful);
  }

  async function handleBlock() {
    setError(null);
    const r = await fetch(`/api/asks/${view.id}/block`, { method: "POST" });
    if (!r.ok) { setError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "That didn't work. Try again."); return; }
    setIsBlocked(true);
  }

  async function unlockedPocket() {
    const kitKey = await unlockKitKey(rpId);
    const pocket = await getPocket(settings, kitKey, false);
    if (!pocket) throw new PersonError("Open your pocket on this device first.");
    return { pocket, kitKey };
  }

  async function handleDeliver() {
    // Already delivered and saved: only the payment is left to finish, so there is nothing to write.
    if (!view.answer && !check.ok) { setError(view.kind === "commission" && !answer.trim() ? "Write a message to go with your piece" : check.reason); return; }
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const { pocket, kitKey } = await unlockedPocket();
      // Money that waited for her arrives now that her pocket is open; deliver only once it is held.
      if (view.state === "waiting" && view.paymentRequestId) {
        setStep(`Receiving ${price} from ${other}…`);
        const requestId = view.paymentRequestId;
        const held = await pocket.settle(async () => ["held", "paid"].includes((await requestStatus(requestId).catch(() => null))?.status ?? ""), RECEIVE_LIMIT_MS);
        if (!held) throw new PersonError(`${other}'s payment hasn't arrived yet. Keep this page open a little longer, or try again.`);
      }
      // A commission's piece: encrypted here, uploaded once; its key reaches the asker only with payment.
      let piece: { assetId: string; contentKey: Uint8Array } | null = null;
      if (view.kind === "commission") {
        if (view.delivery?.creatorWrap) piece = { assetId: view.delivery.assetId, contentKey: await creatorContentKey(kitKey, view.delivery.creatorWrap) };
        else if (file) { setStep("Encrypting and sending your piece…"); piece = await uploadDelivery(view.id, file, kitKey); }
      }
      if (!view.answer) {
        setStep(view.kind === "booking" ? "Marking the session done…" : "Sending…");
        const r = await fetch(`/api/asks/${view.id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answer }) });
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        if (!r.ok) throw new PersonError(j.error ?? "That couldn't be sent. Try again.");
      }
      setStep(`Getting paid ${price}… keep this page open.`);
      const beforeCollect = piece
        ? (hash: string, secret: string) => wrapForAsker(view.id, (piece as { assetId: string }).assetId, (piece as { contentKey: Uint8Array }).contentKey, hash, secret)
        : undefined;
      const out = await confirmGroupOrder(pocket, view.campaignId, beforeCollect);
      if (out.some((o) => o.outcome !== "settled")) throw new PersonError("Your delivery is saved, but the payment didn't finish. Open this page again to retry.");
      router.refresh();
      setStep(null);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  async function handleDecline() {
    setError(null);
    try {
      setStep("Giving the money back…");
      const { pocket } = await unlockedPocket();
      const r = await fetch(`/api/asks/${view.id}/decline`, { method: "POST" });
      if (!r.ok) throw new PersonError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "That didn't work. Try again.");
      await closeGroupOrder(pocket, view.campaignId).catch(() => 0);
      router.refresh();
      setStep(null);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  /** The hold never reached the creator: hold the same request again (F_Failed's "Try again"). */
  async function handleHoldAgain() {
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const { pocket } = await unlockedPocket();
      if (!pocket.channelId || (await pocket.isClosed())) throw new PersonError("Open your pocket and add money first.");
      const have = await spendable(pocket, view.assetId);
      if (have < BigInt(view.price)) throw new PersonError(`Your pocket has ${formatAmount(have, view.assetId)}; this needs ${price}. ${view.assetId === "ckb" ? "Add money" : "Add RUSD"} first.`);
      setStep(`Holding ${price} for ${view.creatorName}…`);
      await joinGroupOrder(pocket, view.campaignId);
      setStep(null);
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  async function handleOpenPiece() {
    if (!view.delivery || !view.paymentHash || !view.deliveryWrap) return;
    setError(null);
    try {
      setStep("Opening your piece…");
      const got = await openDelivery(view.id, view.delivery, view.paymentHash, view.deliveryWrap, async () => getPocket(settings, await unlockKitKey(rpId), false));
      setOpened(got);
      setStep(null);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "Your piece couldn't be opened. Try again."));
    }
  }

  // The asker's hold never reached the creator: the payment-failed screen, retried for this request.
  if (view.state === "failed" && role === "asker") {
    return <PaymentFailed name={view.creatorName} handle={view.creatorHandle} amount={price} retryLabel={`Try again: hold ${price}`}
      onRetry={() => { void handleHoldAgain(); }} progress={step} error={error} testId="ask-failed" />;
  }

  const badge = view.state === "answered" ? ["Paid", "支払済", "ok"] : view.state === "refunded" && view.returning ? ["Coming back", "返金中", ""] : view.state === "refunded" ? ["Refunded", "返金済", ""] : view.state === "held" ? ["Held", "預かり", ""] : ["On its way", "送金中", ""];
  const heading = view.state === "answered" ? (role === "creator" ? `You ${w.delivered}` : `${view.creatorName} ${w.delivered}`)
    : view.state === "refunded" && view.returning ? (view.declined ? (role === "creator" ? "You declined, so it goes back" : `${view.creatorName} couldn't do it, so your money is coming back`) : "The money is going back")
    : view.state === "refunded" ? (view.declined ? (role === "creator" ? "You declined, so it went back" : `${view.creatorName} couldn't do it, so your money is back`) : "The money went back")
    : role === "creator" ? `${other} ${w.asked} you`
    // The money is what is held, not the question (fan audit F-31).
    : view.state === "waiting" ? `Your ${w.thing} is on its way` : `Sent! Your ${price} is held`;
  const creatorTitle = view.state === "answered" || view.state === "refunded" ? heading : `${other} ${w.asked} you`;
  return (
    <>
    {role === "creator"
      // The kana names the kind (a commission is not a question), and a two-line title gets the room
      // to keep its kana clear of the red thread (creator audit P3-31).
      ? <TitleScene title={creatorTitle} jp={view.kind === "commission" ? "ちゅうもん" : view.kind === "booking" ? "よやく" : "しつもん"} height={creatorTitle.length > 16 ? 190 : 166} bg="var(--matcha-light)" art="/art/boardcanswerask-1.svg"
          back={{ href: "/money", label: "Back to Money" }} />
      : <Scene {...SCENES[view.state === "answered" ? "answered" : view.state === "refunded" ? "refunded" : "held"]} back={{ href: `/${view.creatorHandle}`, label: `Back to ${view.creatorName}'s page` }}
          {...(view.state === "waiting" ? { seal: undefined } : {})} />}
    <main className="status-body" data-testid="ask-thread" data-state={view.state} data-kind={view.kind} data-campaign-id={view.campaignId}>
      {role === "asker" && <h1 className={`display status-title${view.state === "waiting" ? "" : " beside-seal"}`}>{heading}</h1>}
      {role === "creator" && (view.state === "held" || view.state === "waiting") && <span className={`pill ${badge[2]}`} style={{ alignSelf: "flex-start" }}>{badge[0]} <span lang="ja">{badge[1]}</span></span>}
      <div className="card" style={{ gap: 6 }}>
        <span className="sub">{role === "creator" ? other : "You"} {w.asked} · {when(view.askedAt)} · {price}</span>
        {view.kind === "booking" && view.slotAt && <strong data-testid="ask-slot">Session: <LocalTime iso={view.slotAt} /></strong>}
        {view.question && <p style={{ margin: 0 }}>&ldquo;{view.question}&rdquo;</p>}
      </div>
      {view.answer && (
        <div className="card" style={{ gap: 6, background: "var(--yuzu-light)" }} data-testid="ask-answer">
          <span className="sub">{view.creatorName} · {view.answeredAt ? when(view.answeredAt) : ""}</span>
          <p style={{ margin: 0 }}>&ldquo;{view.answer}&rdquo;</p>
          {view.delivery && (
            <span className="sub" data-testid="ask-file">Piece: {view.delivery.fileName} · {(view.delivery.bytes / 1024).toFixed(0)} KB</span>
          )}
        </div>
      )}
      {role === "asker" && view.state === "answered" && view.delivery && view.deliveryWrap && (
        opened
          ? <a href={opened.url} download={opened.fileName} className="btn" data-testid="ask-download">Save {opened.fileName}</a>
          : <button type="button" className="btn" disabled={Boolean(step)} onClick={handleOpenPiece}>Open your piece</button>
      )}
      {view.state === "held" && role === "asker" && view.deliveredUnpaid && (
        <p className="hint" data-testid="ask-delivered-unpaid">{view.creatorName} {w.delivered}. You can read it as soon as your {price} finishes reaching {view.creatorName}. If it hasn&apos;t by {when(view.deadline)}, your {price} is released back to you; your pocket takes it in the next time you open Tsunagu.</p>
      )}
      {view.state === "held" && role === "asker" && (
        <>
          <Countdown deadline={view.deadline} who={view.creatorName} verb={view.kind === "booking" ? "marks it done" : view.kind === "commission" ? "delivers" : "answers"} />
          <div className="how-list">
            <ol>
              <li><span className="dot-icon matcha"><Svg svg={HOW.paid} /></span><span>{view.kind === "booking" ? `The session happens: your ${price} is paid to ${view.creatorName}.` : `${view.creatorName} ${w.delivered}: your ${price} is paid.`}</span></li>
              <li><span className="dot-icon fuji"><Svg svg={HOW.back} /></span><span>Nothing by {when(view.deadline)}: it goes back to you as soon as {view.creatorName} opens Tsunagu, or a few days later when its hold ends; your pocket takes it in the next time you open Tsunagu. Nobody can take it.</span></li>
            </ol>
          </div>
        </>
      )}
      {view.state === "waiting" && role === "asker" && <p className="hint" data-testid="ask-on-its-way">Your {price} is set aside and on its way to {view.creatorName}. It is held for {view.creatorName} once {view.creatorName} opens Tsunagu, within a day at most; if not, it goes back. Nothing by {when(view.deadline)}: it goes back to you as soon as {view.creatorName} opens Tsunagu, or a few days later when its hold ends.</p>}
      {view.state === "refunded" && view.returning && role === "asker" && <div className="info-row dashed" data-testid="ask-returning"><span className="dot-icon fuji"><Svg svg={HOW.back} /></span><p><strong className="display" style={{ fontWeight: 400, fontSize: 16 }}>{price} is coming back to you</strong><br /><span className="sub">It goes back as soon as {view.creatorName} opens Tsunagu, or when its hold ends {view.returnsBy ? <>by <LocalTime iso={view.returnsBy} /> at the latest</> : "within a few days"}; your pocket takes it in the next time you open Tsunagu. Nobody can take it.</span></p></div>}
      {view.state === "refunded" && view.returning && role === "creator" && <p className="hint" data-testid="ask-returning">{other}&apos;s {price} goes back once your pocket gives it back: it does that the next time your pocket is open{view.returnsBy ? <>, or it is released when its hold ends, by <LocalTime iso={view.returnsBy} /></> : ""}.</p>}
      {view.state === "refunded" && !view.returning && role === "asker" && <div className="info-row dashed" data-testid="ask-refunded"><span className="dot-icon matcha"><Svg svg={HOW.back} /></span><p><strong className="display" style={{ fontWeight: 400, fontSize: 16 }}>{price} back in your pocket</strong><br /><span className="sub">Your pocket took it back in. Nothing to claim.</span></p></div>}
      {view.state === "refunded" && !view.returning && role === "creator" && <p className="hint" data-testid="ask-refunded">{view.declined ? `${other}'s ${price} went back.` : <>Not {w.delivered} by <LocalTime iso={view.deadline} style="date" />, so {other}&apos;s {price} went back.</>}</p>}
      {view.state === "failed" && role === "creator" && <p className="hint" data-testid="ask-not-held">{other}&apos;s money didn&apos;t reach you, so nothing is held and there is nothing to answer yet. If {other} holds it again, it shows on your home.</p>}
      {view.state === "answered" && <p className="hint" data-testid="ask-paid">{role === "creator" ? `${received} paid to you on delivery (${price} less Tsunagu's ${settings.platformFeeBasisPoints / 100}% fee).` : `${price} paid to ${view.creatorName} on delivery.`}</p>}
      {role === "creator" && open && (
        <>
          {view.kind === "commission" && !view.delivery && !view.answer && (
            <FilePicker label="Your piece" onFile={setFile} chosen={file ? file.name : null}
              detail={file ? `${(file.size / (1024 * 1024)).toFixed(1)} MB · encrypted on this device` : `A file, if there is one: up to ${UNLOCK_MAX_BYTES / (1024 * 1024)} MB, encrypted on this device.`} />
          )}
          {view.delivery && !view.answer && <p className="hint">Piece uploaded: {view.delivery.fileName}.</p>}
          {!view.answer && (
            <label className="form-field"><span>{w.field}</span>
              <textarea rows={view.kind === "booking" ? 3 : 5} maxLength={ANSWER_MAX} value={answer} onChange={(e) => setAnswer(e.target.value)} /></label>
          )}
          {view.kind === "booking" && !sessionStarted && <p className="hint" data-testid="ask-not-yet">You can mark it done once the session starts.</p>}
          <p className="hint">Nothing by {when(view.deadline)}? {price} is released back to {other}, whose pocket takes it in the next time they open Tsunagu.</p>
          {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
          {error && <div className="alert" role="alert">{error}</div>}
          <button type="button" className="btn" disabled={Boolean(step) || (!view.answer && !check.ok) || !sessionStarted} onClick={handleDeliver}>
            {view.answer ? `Finish getting paid ${received}` : `${w.deliverVerb} and get paid ${received}`}
          </button>
          {!view.answer && <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={handleDecline}>Can&apos;t do it: give the money back</button>}
        </>
      )}
      {role === "creator" && view.askerId && (
        isBlocked
          ? <p className="hint" data-testid="ask-blocked">{other} can&apos;t send you requests any more. You can unblock them from this request block&apos;s settings.</p>
          : <button type="button" className="btn second plain small danger" style={{ alignSelf: "flex-start" }} disabled={Boolean(step)} onClick={() => void handleBlock()} data-testid="ask-block">Block {other} from sending more requests</button>
      )}
      {role === "creator" && open && !isBlocked && <p className="hint" style={{ margin: 0 }}>Blocking doesn&apos;t give the money back: decline above to do that.</p>}
      {role === "asker" && view.state === "answered" && (
        <div className="card" style={{ gap: 8 }} data-testid="ask-feedback" data-said={said === null ? "none" : said ? "helpful" : "not"}>
          <strong>Was it helpful?</strong>
          <span className="sub">{view.creatorName}&apos;s request page shows how many people found what they got helpful. Only the count is shown, never your name.</span>
          <div role="radiogroup" aria-label="Was it helpful?" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button type="button" role="radio" aria-checked={said === true} className="choice press" onClick={() => void handleFeedback(true)} data-testid="ask-helpful"><strong>Helpful</strong></button>
            <button type="button" role="radio" aria-checked={said === false} className="choice press" onClick={() => void handleFeedback(false)} data-testid="ask-not-helpful"><strong>Not helpful</strong></button>
          </div>
        </div>
      )}
      {role === "asker" && step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {role === "asker" && error && <div className="alert" role="alert">{error}</div>}
      {role === "asker" && <div className="status-actions">{view.state === "answered" && hasTreat && <Link href={`/${view.creatorHandle}/treat`} className="btn">Send a thank-you treat</Link>}<Link href={`/${view.creatorHandle}`} className={open ? "btn" : "btn second plain"}>Back to {view.creatorName}&apos;s page</Link>{open && <Link href="/pocket/held" className="btn second plain">See everything that is held</Link>}</div>}
    </main>
    </>
  );
}
