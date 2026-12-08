"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { send } from "@/lib/send";

export function JoinTab({ slug, title, signedIn }: { slug: string; title: string; signedIn: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Signed out, the invite travels through sign-in or sign-up and they land back here (QA area E, finding 6).
  const back = encodeURIComponent(`/settle/join/${slug}`);
  async function handleJoin() {
    setBusy(true); setError(null);
    const r = await send<{ id?: string }>(`/api/ledgers/join/${slug}`);
    if (!r.ok || !r.data.id) { setBusy(false); setError(r.ok ? "That didn't work. Try again." : r.error); return; }
    router.push(`/settle/${r.data.id}`);
  }
  return (
    <main className="pocket-body" style={{ gap: 14 }}>
      <h1 className="display" style={{ margin: 0, fontSize: 22 }}>Join the tab for {title}</h1>
      <p className="sub" style={{ margin: 0 }}>Add what you paid for, see who owes whom, and settle up from your pocket.</p>
      {error && <div className="alert" role="alert">{error}</div>}
      {signedIn ? <button type="button" className="btn" disabled={busy} onClick={handleJoin}>Join {title}</button> : (
        <>
          <Link href={`/signin?next=${back}`} className="btn">I have Tsunagu: sign in to join</Link>
          <Link href={`/start?next=${back}`} className="btn second">New here? Get Tsunagu to join</Link>
          <p className="hint" style={{ margin: 0 }}>Either way, you come back to this invite.</p>
        </>
      )}
    </main>
  );
}
