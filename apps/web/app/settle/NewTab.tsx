"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { send } from "@/lib/send";

export function NewTab() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function handleCreate() {
    setBusy(true); setError(null);
    const r = await send<{ id?: string }>("/api/ledgers", { json: { title } });
    if (!r.ok || !r.data.id) { setBusy(false); setError(r.ok ? "That didn't work. Try again." : r.error); return; }
    router.push(`/settle/${r.data.id}`);
  }
  return (
    <div className="card" style={{ gap: 8 }}>
      <label className="form-field"><span>New tab</span><input value={title} maxLength={60} placeholder="Osaka trip" onChange={(e) => setTitle(e.target.value)} /></label>
      {error && <div className="alert" role="alert">{error}</div>}
      <button type="button" className="btn" disabled={busy || !title.trim()} onClick={handleCreate}>Start a tab</button>
    </div>
  );
}
