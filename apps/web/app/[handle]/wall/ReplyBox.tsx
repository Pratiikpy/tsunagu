"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** The creator's reply to one note on their own wall: write, change or take back. */
export function ReplyBox({ id, from, reply }: { id: string; from: string; reply: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(reply ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooLong = [...text].length > 280;

  async function send(method: "PUT" | "DELETE") {
    setBusy(true); setError(null);
    const r = await fetch(`/api/messages/${id}/reply`, {
      method, headers: { "content-type": "application/json" }, body: method === "PUT" ? JSON.stringify({ reply: text }) : undefined,
    }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!r?.ok) { setError(j.error ?? "That didn't save. Check your connection and try again."); return; }
    setOpen(false);
    if (method === "DELETE") setText("");
    router.refresh();
  }

  if (!open) {
    return (
      <button type="button" className="link-btn" onClick={() => setOpen(true)}>
        {reply ? "Change your reply" : `Reply to ${from}`}
      </button>
    );
  }
  return (
    <div className="reply-box">
      <label className="form-field">
        <span>Your reply to {from}</span>
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`reply-count-${id}`} />
        <span id={`reply-count-${id}`} className={tooLong ? "hint error" : "hint"}>{[...text].length} / 280 · everyone can see it</span>
      </label>
      {error && <p role="alert" className="hint error">{error}</p>}
      <div className="row">
        <button type="button" className="btn small" disabled={busy || !text.trim() || tooLong} onClick={() => send("PUT")}>{busy ? "Saving…" : "Post reply"}</button>
        {reply && <button type="button" className="btn small second" disabled={busy} onClick={() => send("DELETE")}>Remove reply</button>}
        <button type="button" className="btn small second plain" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
