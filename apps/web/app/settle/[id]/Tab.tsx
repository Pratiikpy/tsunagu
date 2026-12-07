"use client";

import { formatCkb, grossForNet, parseCkb } from "@tsunagu/core";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { LedgerView } from "@/lib/ledgers";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { ShareTools } from "../../_ui/ShareTools";
import { Scene } from "../../_ui/Scene";
import { LocalPrice } from "../../_ui/LocalPrice";
import { friendlyError, PersonError } from "@/lib/person-error";

const POLL_MS = 4000;

export function Tab({ view, me, inviteUrl, settings, rpId }: { view: LedgerView; me: string; inviteUrl: string; settings: PocketSettings; rpId: string }) {
  const router = useRouter();
  const name = (id: string) => (id === me ? "you" : view.members.find((m) => m.id === id)?.name ?? "someone");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paidBy, setPaidBy] = useState(me);
  const [sharedBy, setSharedBy] = useState<Set<string>>(new Set(view.members.map((m) => m.id)));
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const paying = view.settlements.some((s) => s.status === "paying");
  useEffect(() => {
    if (!paying) return;
    const t = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [paying, router]);

  const mine = BigInt(view.balances[me] ?? "0");
  const myDebts = view.plan.filter((p) => p.from === me);
  const others = view.plan.filter((p) => p.from !== me);
  const parsed = ((): bigint | null => { try { return parseCkb(amount); } catch { return null; } })();

  async function addExpense() {
    setError(null); setStep("Adding…");
    const r = await fetch(`/api/ledgers/${view.id}/entries`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ description, amount, paidBy, sharedBy: [...sharedBy] }) }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    setStep(null);
    if (!r?.ok) { setError(j.error ?? "That didn't work. Try again."); return; }
    setDescription(""); setAmount("");
    router.refresh();
  }

  async function pay(to: string, owed: bigint) {
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new PersonError("Open your pocket and add money first.");
      setStep(`Paying ${name(to)} ${formatCkb(owed)} CKB…`);
      const r = await fetch(`/api/ledgers/${view.id}/settle`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: JSON.stringify({ to }) });
      const j = (await r.json().catch(() => ({}))) as { invoice?: string; paymentHash?: string; price?: string; error?: string };
      if (!r.ok || !j.invoice || !j.paymentHash || !j.price) throw new PersonError(j.error ?? "The payment couldn't start. Nothing was charged.");
      const status = await pocket.pay(j.invoice, j.paymentHash, BigInt(j.price));
      if (status === "Failed") throw new PersonError("The payment didn't go through. Nothing was taken.");
      setStep(null);
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  return (
    <>
    <Scene height={226} bg="var(--matcha-light)" patternArt="/art/boardfsettleup-1.svg" art="/art/boardfsettleup-2.svg" tate="精算" back={{ href: "/settle", label: "Back to Settle up" }} />
    <main className="status-body" data-testid="tab">
      <div>
        <h1 className="display status-title" style={{ fontSize: 22 }}>Settle up for {view.title}</h1>
        <span className="sub">{view.members.map((m) => name(m.id)).join(", ")}</span>
      </div>
      <div className="card" style={{ gap: 6 }} data-testid="my-balance" data-balance={mine.toString()}>
        <strong className="display" style={{ fontSize: 20 }}>{mine === 0n ? "You're even" : mine < 0n ? `Overall, you owe ${formatCkb(-mine)} CKB` : `Overall, you're owed ${formatCkb(mine)} CKB`}</strong>
        {view.plan.length > 0 && <span className="sub">Simplified: {view.plan.length} payment{view.plan.length === 1 ? "" : "s"}{view.naiveCount > view.plan.length ? ` instead of ${view.naiveCount}` : ""}. Nobody&apos;s total changes.</span>}
      </div>
      {myDebts.map((p) => {
        const owed = BigInt(p.amount);
        const gross = grossForNet(owed, settings.platformFeeBasisPoints);
        return (
          <div key={p.to} className="card" style={{ gap: 8 }} data-testid="my-debt">
            <div className="kv"><strong>You owe {name(p.to)}</strong><strong>{formatCkb(owed)} CKB<LocalPrice shannons={owed} /></strong></div>
            {/* What leaves the pocket is exactly `gross`: the debt plus Tsunagu's 1% fee, which the payer covers. */}
            <span className="sub" data-testid="settle-breakdown">{name(p.to)} gets the full {formatCkb(owed)} CKB. You pay {formatCkb(gross)} CKB: that plus Tsunagu&apos;s 1% fee ({formatCkb(gross - owed)} CKB). This really sends the money.</span>
            <button type="button" className="btn" disabled={Boolean(step) || paying} onClick={() => pay(p.to, owed)}>Pay {formatCkb(gross)} CKB to {name(p.to)}</button>
          </div>
        );
      })}
      {others.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
          {others.map((p) => <li key={`${p.from}${p.to}`} className="kv sub"><span>{name(p.from)} owes {name(p.to)}</span><span>{formatCkb(BigInt(p.amount))} CKB</span></li>)}
        </ul>
      )}
      {view.settlements.length > 0 && (
        <section aria-label="Payments" style={{ display: "grid", gap: 4 }}>
          <strong style={{ fontSize: 14 }}>Payments</strong>
          {view.settlements.map((s) => (
            <div key={s.id} className="kv sub" data-testid="settlement" data-status={s.status}><span>{name(s.from)} paid {name(s.to)}</span><span>{formatCkb(BigInt(s.amount))} CKB · {s.status === "paid" ? "Paid" : s.status === "paying" ? "On its way" : "Didn't go through"}</span></div>
          ))}
        </section>
      )}
      {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {error && <div className="alert" role="alert">{error}</div>}
      <section className="card" aria-label="Add an expense" style={{ gap: 8 }}>
        <strong>Add an expense</strong>
        <label className="form-field"><span>What for</span><input value={description} maxLength={80} placeholder="Dinner and the train" onChange={(e) => setDescription(e.target.value)} /></label>
        <label className="form-field"><span>Amount (CKB)</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="form-field"><span>Paid by</span>
          <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>{view.members.map((m) => <option key={m.id} value={m.id}>{name(m.id)}</option>)}</select></label>
        <fieldset className="form-field" style={{ gap: 4 }}>
          <legend>Shared by</legend>
          {view.members.map((m) => (
            <label key={m.id} className="check-row">
              <input type="checkbox" checked={sharedBy.has(m.id)} onChange={(e) => { const n = new Set(sharedBy); if (e.target.checked) n.add(m.id); else n.delete(m.id); setSharedBy(n); }} />{name(m.id)}
            </label>
          ))}
        </fieldset>
        <button type="button" className="btn second plain" disabled={Boolean(step) || !description.trim() || parsed === null || parsed <= 0n || sharedBy.size === 0} onClick={addExpense}>Add expense</button>
      </section>
      {view.entries.length > 0 && (
        <section aria-label="Expenses" style={{ display: "grid", gap: 4 }}>
          <strong style={{ fontSize: 14 }}>Expenses</strong>
          {view.entries.map((e) => <div key={e.id} className="kv sub" data-testid="expense"><span>{e.description} · {name(e.paidBy)} paid</span><span>{formatCkb(BigInt(e.amount))} CKB</span></div>)}
        </section>
      )}
      <ShareTools url={inviteUrl} title={`Join ${view.title}`} heading="Invite friends" hint="Anyone with this link can join the tab and add expenses." />
    </main>
    </>
  );
}
