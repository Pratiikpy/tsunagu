"use client";

import { formatCkb, SHANNONS_PER_CKB } from "@tsunagu/core";
import Link from "next/link";
import { useState } from "react";
import { getPocket, requestStatus, tip, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";

const AMOUNTS = [1n, 5n, 10n].map((c) => c * SHANNONS_PER_CKB);
type State = { kind: "idle" } | { kind: "working"; step: string } | { kind: "paid"; receipt: string | null } | { kind: "error"; message: string; needsPocket?: boolean };

export function TipBlock({ handle, name, settings, rpId }: { handle: string; name: string; settings: PocketSettings; rpId: string }) {
  const [amount, setAmount] = useState(AMOUNTS[1] as bigint);
  const [note, setNote] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });

  async function send() {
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
      for (let i = 0; i < 30; i++) {
        const s = await requestStatus(id);
        if (s.status === "paid") { setState({ kind: "paid", receipt: s.receipt }); return; }
        await new Promise((r) => setTimeout(r, 1000));
      }
      setState({ kind: "paid", receipt: null });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Something went wrong";
      setState({ kind: "error", message: msg, needsPocket: /sign in/i.test(msg) });
    }
  }

  if (state.kind === "paid") {
    return (
      <div className="card" data-testid="tip-paid">
        <span className="pill ok" style={{ alignSelf: "flex-start" }}>Paid</span>
        <p className="lead">{formatCkb(amount)} CKB went straight to {name}.</p>
        {state.receipt && <Link href={`/r/${state.receipt}`} className="btn second">See the receipt</Link>}
      </div>
    );
  }

  return (
    <div className="card">
      <span className="label">Send {name} a treat</span>
      <div className="ways" role="radiogroup" aria-label="Amount">
        {AMOUNTS.map((a) => (
          <button key={a.toString()} type="button" role="radio" aria-checked={a === amount} className="pill press"
            style={{ background: a === amount ? "var(--sakura)" : "var(--white)", fontSize: 14, padding: "6px 14px" }} onClick={() => setAmount(a)}>
            {formatCkb(a)} CKB
          </button>
        ))}
      </div>
      <label className="label" htmlFor="tip-note">Add a note (optional)</label>
      <textarea id="tip-note" maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} rows={2}
        style={{ border: "var(--outline)", borderRadius: 18, padding: 12, font: "inherit", fontWeight: 700, resize: "vertical" }} />
      {state.kind === "working" && <p className="lead" role="status" aria-live="polite">{state.step}</p>}
      {state.kind === "error" && (
        <div className="alert" role="alert">
          {state.message} {state.needsPocket && <Link href="/pocket">Set up my pocket</Link>}
        </div>
      )}
      <button type="button" className="btn" onClick={send} disabled={state.kind === "working"}>Send {formatCkb(amount)} CKB</button>
      <p className="hint">It goes straight to {name}. Tsunagu never holds it.</p>
    </div>
  );
}
