"use client";

import { ANSWER_MAX, formatCkb, UNLOCK_MAX_BYTES, validateAnswer } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AskView } from "@/lib/asks";
import { creatorContentKey, openDelivery, uploadDelivery, wrapForAsker } from "@/lib/commission-client";
import { closeGroupOrder, confirmGroupOrder } from "@/lib/group-order-client";
import { friendlyError, getPocket, requestStatus, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { LocalTime } from "../../_ui/LocalTime";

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
export function AskThread({ view, role, settings, rpId }: { view: AskView; role: "asker" | "creator"; settings: PocketSettings; rpId: string }) {
  const router = useRouter();
  const [answer, setAnswer] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ url: string; fileName: string } | null>(null);
  const price = formatCkb(BigInt(view.price));
  const w = WORDS[view.kind];
  const other = role === "creator" ? view.askerName : view.creatorName;
  // A booking's note is optional; a question or commission needs words.
  const check = view.kind === "booking" && !answer.trim() ? { ok: true as const } : validateAnswer(answer);
  const sessionStarted = view.kind !== "booking" || (view.slotAt !== null && Date.parse(view.slotAt) <= Date.now());
  const open = view.state === "held" || view.state === "waiting";

  async function unlockedPocket() {
    const kitKey = await unlockKitKey(rpId);
    const pocket = await getPocket(settings, kitKey, false);
    if (!pocket) throw new Error("Open your pocket on this device first.");
    return { pocket, kitKey };
  }

  async function handleDeliver() {
    if (!check.ok) { setError(view.kind === "commission" ? "Write a message to go with your piece" : check.reason); return; }
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const { pocket, kitKey } = await unlockedPocket();
      // Money that waited for her arrives now that her pocket is open; deliver only once it is held.
      if (view.state === "waiting" && view.paymentRequestId) {
        setStep(`Receiving ${price} CKB from ${other}…`);
        const requestId = view.paymentRequestId;
        const held = await pocket.settle(async () => ["held", "paid"].includes((await requestStatus(requestId).catch(() => null))?.status ?? ""), RECEIVE_LIMIT_MS);
        if (!held) throw new Error(`${other}'s payment hasn't arrived yet. Keep this page open a little longer, or try again.`);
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
        if (!r.ok) throw new Error(j.error ?? "That couldn't be sent. Try again.");
      }
      setStep(`Getting paid ${price} CKB… keep this page open.`);
      const beforeCollect = piece
        ? (hash: string, secret: string) => wrapForAsker(view.id, (piece as { assetId: string }).assetId, (piece as { contentKey: Uint8Array }).contentKey, hash, secret)
        : undefined;
      const out = await confirmGroupOrder(pocket, view.campaignId, beforeCollect);
      if (out.some((o) => o.outcome !== "settled")) throw new Error("Your delivery is saved, but the payment didn't finish. Open this page again to retry.");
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
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "That didn't work. Try again.");
      await closeGroupOrder(pocket, view.campaignId).catch(() => 0);
      router.refresh();
      setStep(null);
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

  const badge = view.state === "answered" ? ["Paid", "支払済", "ok"] : view.state === "refunded" ? ["Refunded", "返金済", ""] : view.state === "held" ? ["Held", "預かり", ""] : ["On its way", "送金中", ""];
  const heading = view.state === "answered" ? (role === "creator" ? `You ${w.delivered}` : `${view.creatorName} ${w.delivered}`)
    : view.state === "refunded" ? (view.declined ? (role === "creator" ? "You said you couldn't, so the money went back" : `${view.creatorName} couldn't do it, so your money is back`) : "The money went back")
    : role === "creator" ? `${other} ${w.asked} you`
    : view.state === "waiting" ? `Your ${w.thing} is on its way` : `Your ${w.thing} is held`;
  return (
    <main className="pocket-body" style={{ gap: 14 }} data-testid="ask-thread" data-state={view.state} data-kind={view.kind} data-campaign-id={view.campaignId}>
      <Link href={role === "creator" ? "/money" : `/${view.creatorHandle}`} className="see-all">← {role === "creator" ? "Money" : `${view.creatorName}'s page`}</Link>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
        <span className={`pill ${badge[2]}`}>{badge[0]} <span lang="ja">{badge[1]}</span></span>
        <h1 className="display" style={{ margin: 0, fontSize: 21 }}>{heading}</h1>
      </div>
      <div className="card" style={{ gap: 6 }}>
        <span className="sub">{role === "creator" ? other : "You"} {w.asked} · {when(view.askedAt)} · {price} CKB</span>
        {view.kind === "booking" && view.slotAt && <strong data-testid="ask-slot">Session: <LocalTime iso={view.slotAt} /></strong>}
        {view.question && <p style={{ margin: 0 }}>&ldquo;{view.question}&rdquo;</p>}
      </div>
      {view.answer && (
        <div className="card" style={{ gap: 6 }} data-testid="ask-answer">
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
      {view.state === "held" && role === "asker" && (view.kind === "booking"
        ? <p className="hint">{view.creatorName} marks the session done after it starts: then your {price} CKB is paid. If it doesn&apos;t happen, it comes back by itself by {when(view.deadline)}.</p>
        : <p className="hint">{view.creatorName} has until {when(view.deadline)}: then your {price} CKB is paid. Nothing by then: it comes back by itself.</p>
      )}
      {view.state === "waiting" && role === "asker" && <p className="hint" data-testid="ask-on-its-way">Your {price} CKB is set aside and on its way to {view.creatorName}. It is held for {view.creatorName} as soon as {view.creatorName} next opens Tsunagu. Nothing by {when(view.deadline)}: it comes back by itself.</p>}
      {view.state === "refunded" && <p className="hint" data-testid="ask-refunded">{role === "asker" ? `Your ${price} CKB is back in your pocket. It came back by itself; nothing to claim.` : view.declined ? `${other}'s ${price} CKB went back.` : `Not ${w.delivered} by ${new Date(view.deadline).toLocaleDateString()}, so ${other}'s ${price} CKB went back.`}</p>}
      {view.state === "answered" && <p className="hint" data-testid="ask-paid">{role === "creator" ? `${price} CKB paid to you on delivery.` : `${price} CKB paid to ${view.creatorName} on delivery.`}</p>}
      {role === "creator" && open && (
        <>
          {view.kind === "commission" && !view.delivery && !view.answer && (
            <div className="form-field">
              <label htmlFor="piece-file">Your piece</label>
              <input id="piece-file" type="file" aria-describedby="piece-hint" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <span id="piece-hint" className="sub">A file, if there is one: up to {UNLOCK_MAX_BYTES / (1024 * 1024)} MB, encrypted on this device.</span>
            </div>
          )}
          {view.delivery && !view.answer && <p className="hint">Piece uploaded: {view.delivery.fileName}.</p>}
          {!view.answer && (
            <label className="form-field"><span>{w.field}</span>
              <textarea rows={view.kind === "booking" ? 3 : 5} maxLength={ANSWER_MAX} value={answer} onChange={(e) => setAnswer(e.target.value)} /></label>
          )}
          {view.kind === "booking" && !sessionStarted && <p className="hint" data-testid="ask-not-yet">You can mark it done once the session starts.</p>}
          <p className="hint">Nothing by {when(view.deadline)}? {other} gets {price} CKB back by itself.</p>
          {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
          {error && <div className="alert" role="alert">{error}</div>}
          <button type="button" className="btn" disabled={Boolean(step) || (!view.answer && !check.ok) || !sessionStarted} onClick={handleDeliver}>
            {view.answer ? `Finish getting paid ${price} CKB` : `${w.deliverVerb} and get paid ${price} CKB`}
          </button>
          {!view.answer && <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={handleDecline}>Can&apos;t do it: give the money back</button>}
        </>
      )}
      {role === "asker" && step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {role === "asker" && error && <div className="alert" role="alert">{error}</div>}
    </main>
  );
}
