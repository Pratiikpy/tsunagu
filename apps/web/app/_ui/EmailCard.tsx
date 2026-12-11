"use client";

import { useState } from "react";
import { send } from "@/lib/send";

type Props = { initial: { email: string | null; verified: boolean } };

/**
 * Optional email (ADR-166): add an address, prove it with a six-digit code, and get receipts,
 * order updates and "money is waiting for you" by email as well as push. Shown only where the
 * operator set email up.
 */
export function EmailCard({ initial }: Props) {
  const [email, setEmail] = useState(initial.email ?? "");
  const [saved, setSaved] = useState(initial);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask() {
    setBusy(true); setError(null);
    const r = await send<{ email: string }>("/api/me/email", { json: { email } });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setCodeSent(true); setSaved({ email: r.data.email, verified: false });
  }
  async function verify() {
    setBusy(true); setError(null);
    const r = await send("/api/me/email", { method: "PUT", json: { code } });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setCodeSent(false); setCode(""); setSaved({ email: saved.email, verified: true });
  }
  async function remove() {
    setBusy(true); setError(null);
    const r = await send("/api/me/email", { method: "DELETE" });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setSaved({ email: null, verified: false }); setEmail(""); setCodeSent(false);
  }

  return (
    <section className="card" aria-labelledby="email-title" data-testid="email-card" style={{ gap: 8 }}>
      <strong id="email-title">Email, if you like</strong>
      <span className="sub">Receipts, order updates and &ldquo;money is waiting for you&rdquo; by email as well as on this device. Optional; remove it any time.</span>
      {saved.verified && saved.email && !codeSent ? (
        <div className="kv" style={{ flexWrap: "wrap", gap: 8 }}>
          <span data-testid="email-verified"><strong>{saved.email}</strong> <span className="pill ok">Verified</span></span>
          <button type="button" className="btn second small" disabled={busy} onClick={remove}>Remove</button>
        </div>
      ) : codeSent ? (
        <>
          <label className="form-field"><span>The six-digit code sent to {saved.email}</span>
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} data-testid="email-code" /></label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn small" disabled={busy || code.length !== 6} onClick={verify} data-testid="email-verify">Confirm</button>
            <button type="button" className="btn second small" disabled={busy} onClick={ask}>Send a new code</button>
          </div>
        </>
      ) : (
        <>
          <label className="form-field"><span>Your email</span>
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" data-testid="email-input" /></label>
          <button type="button" className="btn small" style={{ alignSelf: "flex-start" }} disabled={busy || !email.trim()} onClick={ask} data-testid="email-send">Send me a code</button>
        </>
      )}
      {error && <div className="alert" role="alert">{error}</div>}
    </section>
  );
}
