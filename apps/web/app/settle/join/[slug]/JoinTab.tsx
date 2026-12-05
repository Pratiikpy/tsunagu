"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function JoinTab({ slug, title, signedIn }: { slug: string; title: string; signedIn: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function handleJoin() {
    setBusy(true); setError(null);
    const r = await fetch(`/api/ledgers/join/${slug}`, { method: "POST" }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!r?.ok || !j.id) { setBusy(false); setError(j.error ?? "That didn't work. Try again."); return; }
    router.push(`/settle/${j.id}`);
  }
  return (
    <main className="pocket-body" style={{ gap: 14 }}>
      <h1 className="display" style={{ margin: 0, fontSize: 22 }}>Join the tab for {title}</h1>
      <p className="sub" style={{ margin: 0 }}>Add what you paid for, see who owes whom, and settle up from your pocket.</p>
      {error && <div className="alert" role="alert">{error}</div>}
      {signedIn ? <button type="button" className="btn" disabled={busy} onClick={handleJoin}>Join {title}</button> : <Link href="/start" className="btn">Get a Tsunagu pocket to join</Link>}
    </main>
  );
}
