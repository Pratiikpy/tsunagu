"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { send } from "@/lib/send";

/** Mark an account as a test account, or count it as real again, by its handle. */
export function MarkTestAccount() {
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function handleMark(test: boolean) {
    setBusy(true);
    setMessage(null);
    const r = await send<{ handle: string }>("/api/operator/test-accounts", { json: { handle, test } });
    setBusy(false);
    if (!r.ok) { setMessage({ ok: false, text: r.error }); return; }
    setMessage({ ok: true, text: test ? `${r.data.handle} is now left out as a test account.` : `${r.data.handle} counts as a real account again.` });
    router.refresh();
  }

  return (
    <form className="op-mark" onSubmit={(e) => { e.preventDefault(); void handleMark(true); }} data-testid="op-mark">
      <label className="form-field" style={{ gap: 6 }}>
        <span>Handle</span>
        <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="hana_draws" autoCapitalize="none" autoComplete="off" spellCheck={false} required />
      </label>
      <div className="op-mark-buttons">
        <button type="submit" className="btn second press" disabled={busy || !handle.trim()}>Mark as test</button>
        <button type="button" className="btn second press" disabled={busy || !handle.trim()} onClick={() => void handleMark(false)}>Count as real</button>
      </div>
      {message && (message.ok
        ? <p role="status" className="sub" style={{ margin: 0 }} data-testid="op-mark-done">{message.text}</p>
        : <div className="alert" role="alert">{message.text}</div>)}
    </form>
  );
}
