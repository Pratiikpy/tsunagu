"use client";

import { formatCkb, platformFee, SHANNONS_PER_CKB } from "@tsunagu/core";
import Link from "next/link";
import { useState } from "react";
import { getPocket, requestStatus, tip, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { Svg } from "../../_ui/Svg";

const AMOUNTS = [1n, 5n, 10n, 50n].map((c) => c * SHANNONS_PER_CKB);
const CONFIRM_TRIES = 30;

type State =
  | { kind: "idle" }
  | { kind: "working"; step: string }
  | { kind: "paid"; receipt: string | null }
  | { kind: "error"; message: string; needsPocket: boolean };

type Props = { handle: string; name: string; settings: PocketSettings; rpId: string; closeIcon: string; heartIcon: string };

/** Choose an amount, add a note, pay from the visitor's own pocket, then confirm with the server. */
export function TreatSheet({ handle, name, settings, rpId, closeIcon, heartIcon }: Props) {
  const [amount, setAmount] = useState(AMOUNTS[1] as bigint);
  const [note, setNote] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const { fee, payeeAmount } = platformFee(amount, settings.platformFeeBasisPoints);
  const busy = state.kind === "working";

  async function handleSend() {
    try {
      setState({ kind: "working", step: "Unlocking your pocket…" });
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId) {
        setState({ kind: "error", message: "Set up your pocket first, then come back to send this.", needsPocket: true });
        return;
      }
      setState({ kind: "working", step: `Sending to ${name}…` });
      const { id, status } = await tip(pocket, handle, amount, note);
      if (status !== "Success") throw new Error("The payment didn't go through. Nothing left your pocket.");
      setState({ kind: "working", step: "Confirming…" });
      for (let i = 0; i < CONFIRM_TRIES; i++) {
        const s = await requestStatus(id);
        if (s.status === "paid") { setState({ kind: "paid", receipt: s.receipt }); return; }
        await new Promise((r) => setTimeout(r, 1000));
      }
      setState({ kind: "paid", receipt: null });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Something went wrong. Nothing left your pocket.";
      setState({ kind: "error", message, needsPocket: /sign in/i.test(message) });
    }
  }

  const close = (
    <Link href={`/${handle}`} aria-label={`Close and go back to ${name}'s page`} className="round-btn press sheet-close"><Svg svg={closeIcon} /></Link>
  );

  if (state.kind === "paid") {
    return (
      <>
        {close}
        <div className="sheet-title" data-testid="tip-paid">
          <span className="pill ok">Paid</span>
          <h1 className="display">Treat sent!</h1>
          <p>{formatCkb(amount)} CKB went straight to {name}.</p>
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
        <h1 className="display">Send {name} a treat</h1>
        <p>Goes straight to {name}, right away.</p>
      </div>
      <div role="group" aria-label="Treat amount" className="amount-grid">
        {AMOUNTS.map((a) => (
          <button key={a.toString()} type="button" aria-pressed={a === amount} className="amount press" disabled={busy}
            onClick={() => setAmount(a)}>{formatCkb(a)} CKB</button>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <label htmlFor="treat-note" style={{ fontSize: 13, fontWeight: 900, paddingLeft: 4 }}>Say something nice (optional)</label>
        <textarea id="treat-note" className="note" rows={2} maxLength={280} value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="breakdown">
        <div><span>{name} gets</span><strong>{formatCkb(payeeAmount)} CKB</strong></div>
        <div><span>Tsunagu fee ({settings.platformFeeBasisPoints / 100}%)</span><strong>{formatCkb(fee)} CKB</strong></div>
        <hr />
        <div><strong>You pay</strong><span className="display" style={{ fontSize: 15 }}>{formatCkb(amount)} CKB</span></div>
      </div>
      {state.kind === "working" && <p className="hint" role="status" aria-live="polite">{state.step}</p>}
      {state.kind === "error" && (
        <div className="alert" role="alert">
          {state.message} {state.needsPocket && <Link href="/pocket">Set up my pocket</Link>}
        </div>
      )}
      <button type="button" className="btn" onClick={handleSend} disabled={busy}><Svg svg={heartIcon} />Send {formatCkb(amount)} CKB treat</button>
      <p className="hint" style={{ marginTop: -2 }}>Your note goes on {name}&apos;s thank-you wall.</p>
    </>
  );
}
