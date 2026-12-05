"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function NewTab() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function handleCreate() {
    setBusy(true); setError(null);
    const r = await fetch("/api/ledgers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!r?.ok || !j.id) { setBusy(false); setError(j.error ?? "That didn't work. Try again."); return; }
    router.push(`/settle/${j.id}`);
  }
  return (
    <div className="card" style={{ gap: 8 }}>
      <label className="form-field"><span>New tab</span><input value={title} maxLength={60} placeholder="Osaka trip" onChange={(e) => setTitle(e.target.value)} /></label>
      {error && <div className="alert" role="alert">{error}</div>}
      <button type="button" className="btn" disabled={busy || !title.trim()} onClick={handleCreate}>Start a tab</button>
    </div>
  );
}
