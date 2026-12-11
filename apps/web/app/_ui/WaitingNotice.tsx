"use client";

import { useEffect, useRef, useState } from "react";
import { requestStatus } from "@/lib/pocket-client";
import { LocalTime } from "./LocalTime";

const POLL_MS = 4000;

type Props = {
  /** The payment request being followed. */
  requestId: string;
  /** Who it is for, as the page names them. */
  name: string;
  /** What was paid, already formatted. */
  amount: string;
  /** Called once when the payment lands, or once it can no longer land (failed, returned). */
  onFinal?: (status: "paid" | "returned") => void;
};

/**
 * What a payer sees while a payment has left their pocket but not landed. Read from the server's
 * hub read every few seconds: when the payee's pocket is away it says so, and when the money comes
 * back if she never takes it in (the hub's own time, or the payer's payment expiry once the hub has
 * handed it to her; QA area C, findings 1 and 5). Nothing is guessed: with no time from the hub,
 * no time is shown.
 */
export function WaitingNotice({ requestId, name, amount, onFinal }: Props) {
  const [state, setState] = useState<{ waiting: boolean; returnsAt: string | null }>({ waiting: false, returnsAt: null });
  // The latest callback, without restarting the poll when the parent re-renders.
  const final = useRef(onFinal);
  useEffect(() => { final.current = onFinal; }, [onFinal]);
  useEffect(() => {
    let alive = true;
    let done = false;
    const check = async () => {
      const s = await requestStatus(requestId).catch(() => null);
      if (!alive || done || !s) return;
      if (s.status === "paid") { done = true; final.current?.("paid"); return; }
      if (s.status === "refunded" || s.status === "failed" || s.status === "expired") { done = true; final.current?.("returned"); return; }
      setState({ waiting: s.status === "waiting", returnsAt: s.returnsAt });
    };
    void check();
    const t = setInterval(() => { void check(); }, POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, [requestId]);

  if (!state.waiting) {
    return <p className="hint" role="status" data-testid="payment-on-its-way">Your {amount} is on its way to {name}. This page updates when it lands.</p>;
  }
  return (
    <div className="card" role="status" data-testid="payment-waiting" style={{ gap: 6 }}>
      <span className="pill wait" style={{ alignSelf: "flex-start" }}>Waiting <span lang="ja">待ち</span></span>
      <strong className="display" style={{ fontWeight: 400 }}>Waiting for {name} to come online</strong>
      <p style={{ margin: 0 }}>Your {amount} is safely on its way. It lands the next time {name} opens Tsunagu.</p>
      <div className="kv"><span>If not accepted by</span><strong>{state.returnsAt ? <LocalTime iso={state.returnsAt} /> : "its time limit"}</strong></div>
      <p className="sub" style={{ margin: 0 }}>Then it is released back to you, and your pocket takes it in while Tsunagu is open. Nothing is lost.</p>
    </div>
  );
}
