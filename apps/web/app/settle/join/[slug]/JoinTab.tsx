"use client";

import { formatCkb } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { send } from "@/lib/send";
import { Scene } from "../../../_ui/Scene";
import { LocalPrice } from "../../../_ui/LocalPrice";

type Props = {
  slug: string; title: string; signedIn: boolean;
  /** Who started the tab, by the name they chose; null if unknown. */
  owner: string | null;
  /** Everyone in the tab now. */
  members: string[];
  expenses: number;
  /** All expenses added so far, in shannons. */
  total: string;
};

/** The invite to a shared tab (fan audit F-19): what it is, who is in it, and what joining means. */
export function JoinTab({ slug, title, signedIn, owner, members, expenses, total }: Props) {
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
    <>
      <Scene height={226} bg="var(--matcha-light)" patternArt="/art/boardfsettleup-1.svg" art="/art/boardfsettleup-2.svg" tate="精算" />
      <main className="status-body" data-testid="join-tab">
        <div>
          <h1 className="display status-title" style={{ fontSize: 22 }}>{owner ? `${owner} invited you to the tab for ${title}` : `Join the tab for ${title}`}</h1>
          <p className="status-sub" style={{ marginTop: 4 }}>A shared tab: everyone adds what they paid for, Tsunagu works out who owes whom, and you settle up from your pocket.</p>
        </div>
        <div className="card" style={{ gap: 6 }} data-testid="join-tab-summary">
          <div className="kv"><span>In the tab</span><strong>{members.length ? members.join(", ") : "Nobody yet"}</strong></div>
          <div className="kv"><span>Expenses so far</span><strong>{expenses === 0 ? "None yet" : <>{expenses} {expenses === 1 ? "expense" : "expenses"}, {formatCkb(BigInt(total))} CKB<LocalPrice shannons={total} /></>}</strong></div>
          <p className="sub" style={{ margin: 0 }}>Joining doesn&apos;t make you owe anything. Expenses already added are shared only by the people chosen when they were added.</p>
        </div>
        {error && <div className="alert" role="alert">{error}</div>}
        {signedIn ? <button type="button" className="btn" disabled={busy} onClick={handleJoin}>Join {title}</button> : (
          <>
            <Link href={`/signin?next=${back}`} className="btn">I have Tsunagu: sign in to join</Link>
            <Link href={`/start?next=${back}`} className="btn second">New here? Get Tsunagu to join</Link>
            <p className="hint" style={{ margin: 0 }}>Either way, you come back to this invite.</p>
          </>
        )}
      </main>
    </>
  );
}
