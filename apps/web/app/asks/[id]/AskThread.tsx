"use client";

import { ANSWER_MAX, formatCkb, validateAnswer } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AskView } from "@/lib/asks";
import { LocalTime } from "../../_ui/LocalTime";
import { confirmGroupOrder } from "@/lib/group-order-client";
import { getPocket, requestStatus, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";

/** How long the creator's open pocket waits for money that was on its way to arrive. */
const RECEIVE_LIMIT_MS = 120_000;

const when = (iso: string) => <LocalTime iso={iso} />;

/** The question and its money state; the creator answers here and is paid in the same step. */
export function AskThread({ view, role, settings, rpId }: { view: AskView; role: "asker" | "creator"; settings: PocketSettings; rpId: string }) {
  const router = useRouter();
  const [answer, setAnswer] = useState("");
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const price = formatCkb(BigInt(view.price));
  const check = validateAnswer(answer);
  const other = role === "creator" ? view.askerName : view.creatorName;

  async function handleAnswer() {
    if (!check.ok) { setError(check.reason); return; }
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket) throw new Error("Open your pocket on this device first.");
      // Money that waited for her arrives now that her pocket is open; answer only once it is held.
      if (view.state === "waiting" && view.paymentRequestId) {
        setStep(`Receiving ${price} CKB from ${other}…`);
        const requestId = view.paymentRequestId;
        const held = await pocket.settle(async () => ["held", "paid"].includes((await requestStatus(requestId).catch(() => null))?.status ?? ""), RECEIVE_LIMIT_MS);
        if (!held) throw new Error(`${other}'s payment hasn't arrived yet. Keep this page open a little longer, or try again.`);
      }
      if (!view.answer) {
        setStep("Sending your answer…");
        const r = await fetch(`/api/asks/${view.id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answer }) });
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        if (!r.ok) throw new Error(j.error ?? "Your answer couldn't be sent. Try again.");
      }
      setStep(`Getting paid ${price} CKB… keep this page open.`);
      const out = await confirmGroupOrder(pocket, view.campaignId);
      if (out.some((o) => o.outcome !== "settled")) throw new Error("Your answer is saved, but the payment didn't finish. Open this page again to retry.");
      router.refresh();
      setStep(null);
    } catch (e) {
      setStep(null);
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
  }

  const badge = view.state === "answered" ? ["Paid", "支払済", "ok"] : view.state === "refunded" ? ["Refunded", "返金済", ""] : view.state === "held" ? ["Held", "預かり", ""] : ["On its way", "送金中", ""];
  return (
    <main className="pocket-body" style={{ gap: 14 }} data-testid="ask-thread" data-state={view.state} data-campaign-id={view.campaignId}>
      <Link href={role === "creator" ? "/money" : `/${view.creatorHandle}`} className="see-all">← {role === "creator" ? "Money" : `${view.creatorName}'s page`}</Link>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
        <span className={`pill ${badge[2]}`}>{badge[0]} <span lang="ja">{badge[1]}</span></span>
        <h1 className="display" style={{ margin: 0, fontSize: 21 }}>
          {view.state === "answered" ? (role === "creator" ? "You answered" : `${view.creatorName} answered`)
            : view.state === "refunded" ? "The money went back"
            : role === "creator" ? `${other} asked you`
            : view.state === "waiting" ? "Your question is on its way" : "Your question is held"}
        </h1>
      </div>
      <div className="card" style={{ gap: 6 }}>
        <span className="sub">{role === "creator" ? other : "You"} asked · {when(view.askedAt)} · {price} CKB</span>
        <p style={{ margin: 0 }}>&ldquo;{view.question}&rdquo;</p>
      </div>
      {view.answer && (
        <div className="card" style={{ gap: 6 }} data-testid="ask-answer">
          <span className="sub">{view.creatorName} · {view.answeredAt ? when(view.answeredAt) : ""}</span>
          <p style={{ margin: 0 }}>&ldquo;{view.answer}&rdquo;</p>
        </div>
      )}
      {view.state === "held" && role === "asker" && (
        <p className="hint">{view.creatorName} answers by {when(view.deadline)}: then your {price} CKB is paid. No answer by then: it comes back by itself.</p>
      )}
      {view.state === "waiting" && role === "asker" && <p className="hint" data-testid="ask-on-its-way">Your {price} CKB is set aside and on its way to {view.creatorName}. It is held for {view.creatorName} as soon as {view.creatorName} next opens Tsunagu. No answer by {when(view.deadline)}: it comes back by itself.</p>}
      {view.state === "refunded" && <p className="hint" data-testid="ask-refunded">{role === "asker" ? `Your ${price} CKB is back in your pocket. It came back by itself; nothing to claim.` : `Not answered by ${when(view.deadline)}, so ${other}'s ${price} CKB went back.`}</p>}
      {view.state === "answered" && <p className="hint" data-testid="ask-paid">{role === "creator" ? `${price} CKB paid to you when you answered.` : `${price} CKB paid to ${view.creatorName} with the answer.`}</p>}
      {role === "creator" && (view.state === "held" || view.state === "waiting") && (
        <>
          {!view.answer && (
            <label className="form-field"><span>Your answer</span>
              <textarea rows={5} maxLength={ANSWER_MAX} value={answer} onChange={(e) => setAnswer(e.target.value)} /></label>
          )}
          <p className="hint">Not answered by {when(view.deadline)}? {other} gets {price} CKB back by itself.</p>
          {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
          {error && <div className="alert" role="alert">{error}</div>}
          <button type="button" className="btn" disabled={Boolean(step) || (!view.answer && !check.ok)} onClick={handleAnswer}>
            {view.answer ? `Finish getting paid ${price} CKB` : `Send answer and get paid ${price} CKB`}
          </button>
        </>
      )}
    </main>
  );
}
