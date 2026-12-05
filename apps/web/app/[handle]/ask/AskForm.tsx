"use client";

import { formatCkb, QUESTION_MAX, validateQuestion } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { joinGroupOrder } from "@/lib/group-order-client";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { LocalPrice } from "../../_ui/LocalPrice";

type Props = {
  handle: string; name: string; blockId: string; title: string; price: string; days: number;
  signedIn: boolean; isCreator: boolean; settings: PocketSettings; rpId: string;
};

/**
 * Ask, then hold the price (F_Ask). The question is saved first; then the asker's pocket makes the
 * secret and holds the money against it. Nothing reaches the creator until she answers.
 */
export function AskForm({ handle, name, blockId, title, price, days, signedIn, isCreator, settings, rpId }: Props) {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cost = formatCkb(BigInt(price));
  const check = validateQuestion(question);

  async function handleAsk() {
    if (!check.ok) { setError(check.reason); return; }
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new Error("Open your pocket and add money first.");
      setStep("Sending your question…");
      const r = await fetch("/api/asks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle, blockId, question }) });
      const j = (await r.json().catch(() => ({}))) as { askId?: string; campaignId?: string; error?: string };
      if (!r.ok || !j.askId || !j.campaignId) throw new Error(j.error ?? "Your question couldn't be sent. Nothing was taken.");
      setStep(`Holding ${cost} CKB for ${name}…`);
      await joinGroupOrder(pocket, j.campaignId);
      router.push(`/asks/${j.askId}`);
    } catch (e) {
      setStep(null);
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
  }

  return (
    <main className="pocket-body" style={{ gap: 14 }}>
      <Link href={`/${handle}`} className="see-all">← {name}&apos;s page</Link>
      <h1 className="display" style={{ margin: 0, fontSize: 22 }}>{title}</h1>
      <p className="sub" style={{ margin: 0 }}>{name} replies in writing. {cost} CKB a question.<LocalPrice shannons={price} /></p>
      <label className="form-field">
        <span>Your question</span>
        <textarea rows={4} maxLength={QUESTION_MAX} value={question} onChange={(e) => setQuestion(e.target.value)} />
        <span className="sub" style={{ textAlign: "right" }}>{[...question].length} / {QUESTION_MAX}</span>
      </label>
      <div className="card how-money" style={{ gap: 6 }}>
        <strong>Held now. Set aside, not sent to {name}.</strong>
        <span className="sub">{name} is paid only after answering.</span>
        <span className="sub">No answer in {days} day{days === 1 ? "" : "s"}? It comes back by itself.</span>
      </div>
      {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {error && <div className="alert" role="alert">{error}</div>}
      {isCreator ? <p className="hint">This is your own page.</p>
        : !signedIn ? <Link href="/start" className="btn">Get a Tsunagu pocket to ask</Link>
        : <button type="button" className="btn" disabled={Boolean(step) || !check.ok} onClick={handleAsk}>Hold {cost} CKB and ask</button>}
    </main>
  );
}
