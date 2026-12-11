"use client";

import { expenseChangeRefusal, formatCkb, parseCkb, sharesRefusal } from "@tsunagu/core";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { LedgerView } from "@/lib/ledgers";
import type { PocketSettings } from "@/lib/pocket-client";
import { ShareTools } from "../../_ui/ShareTools";
import { Scene } from "../../_ui/Scene";
import { DebtCard } from "./DebtCard";
import { PaidKnot } from "../../_ui/PaidKnot";
import { send } from "@/lib/send";

const POLL_MS = 4000;

type Entry = LedgerView["entries"][number];

export function Tab({ view, me, fits, inviteUrl, settings, rpId }: { view: LedgerView; me: string; fits: Record<string, string | null>; inviteUrl: string; settings: PocketSettings; rpId: string }) {
  const router = useRouter();
  const name = (id: string) => (id === me ? "you" : view.members.find((m) => m.id === id)?.name ?? "someone");
  const everyone = () => new Set(view.members.map((m) => m.id));
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paidBy, setPaidBy] = useState(me);
  const [sharedBy, setSharedBy] = useState<Set<string>>(everyone);
  // Equal shares, or an exact amount per person (ADR-225).
  const [exact, setExact] = useState(false);
  const [shareText, setShareText] = useState<Record<string, string>>({});
  /** The expense being corrected, or null when the form adds a new one. */
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** A payment this person just made here: the tab shows it tied off (fan audit F-18). */
  const [justPaid, setJustPaid] = useState<{ to: string; amount: bigint } | null>(null);
  // A failed attempt moved nothing: it is not a payment, and the tab doesn't list it (QA area E, finding 2).
  const shown = view.settlements.filter((s) => s.status !== "failed");
  const paying = shown.some((s) => s.status === "paying");
  const myPaying = shown.some((s) => s.from === me && s.status === "paying");
  useEffect(() => {
    if (!paying) return;
    const t = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [paying, router]);
  // Coming back to the tab shows what the others changed meanwhile.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") router.refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router]);

  const mine = BigInt(view.balances[me] ?? "0");
  const myDebts = view.plan.filter((p) => p.from === me);
  const others = view.plan.filter((p) => p.from !== me);
  const parsed = ((): bigint | null => { try { return parseCkb(amount); } catch { return null; } })();
  const ordered = view.members.map((m) => m.id).filter((id) => sharedBy.has(id));
  const exactShares = ordered.map((id) => { try { return parseCkb(shareText[id] ?? ""); } catch { return null; } });
  const exactTotal = exactShares.reduce<bigint>((a, s) => a + (s ?? 0n), 0n);
  const exactProblem = !exact || parsed === null ? null
    : exactShares.some((s) => s === null) ? "Type each share as a number of CKB, like 12 or 0" : sharesRefusal(parsed, ordered, exactShares as bigint[]);
  const moments = view.settlements.map((s) => ({ at: new Date(s.at), status: s.status }));
  const canChange = (e: Entry) => expenseChangeRefusal({ createdBy: e.createdBy, createdAt: new Date(e.at) }, me, moments) === null;

  function resetForm() {
    setEditing(null); setDescription(""); setAmount(""); setPaidBy(me); setSharedBy(everyone()); setExact(false); setShareText({});
  }

  function startEdit(e: Entry) {
    setError(null); setRemoving(null);
    setEditing(e.id); setDescription(e.description); setAmount(formatCkb(BigInt(e.amount)).replace(/,/g, "")); setPaidBy(e.paidBy); setSharedBy(new Set(e.sharedBy));
    setExact(Boolean(e.shares)); setShareText(e.shares ? Object.fromEntries(e.sharedBy.map((id, i) => [id, formatCkb(BigInt(e.shares?.[i] ?? "0")).replace(/,/g, "")])) : {});
  }

  async function saveExpense() {
    setError(null); setStep(editing ? "Saving…" : "Adding…");
    const url = editing ? `/api/ledgers/${view.id}/entries/${editing}` : `/api/ledgers/${view.id}/entries`;
    const r = await send(url, { method: editing ? "PATCH" : "POST", json: { description, amount, paidBy, sharedBy: ordered, ...(exact ? { shares: ordered.map((id) => shareText[id] ?? "") } : {}) }, fallback: "That didn't save. Try again." });
    setStep(null);
    if (!r.ok) { setError(r.error); return; }
    resetForm();
    router.refresh();
  }

  async function removeExpense(id: string) {
    setError(null); setStep("Removing…");
    const r = await send(`/api/ledgers/${view.id}/entries/${id}`, { method: "DELETE", fallback: "That wasn't removed. Try again." });
    setStep(null); setRemoving(null);
    if (!r.ok) { setError(r.error); return; }
    if (editing === id) resetForm();
    router.refresh();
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
      {justPaid && (
        <div className="card" data-testid="settle-paid" style={{ gap: 6, alignItems: "center", textAlign: "center" }}>
          <PaidKnot label={`Paid: ${formatCkb(justPaid.amount)} CKB tied to ${justPaid.to}`} />
          <strong className="display" style={{ fontSize: 18 }}>You paid {justPaid.to} {formatCkb(justPaid.amount)} CKB</strong>
          <span className="sub">It&apos;s in the tab&apos;s payments below, and its receipt is in your pocket&apos;s activity.</span>
        </div>
      )}
      {view.entries.some((e) => !e.sharedBy.includes(me)) && (
        // Joining late shares nothing already on the tab (fan audit F-19): say so, and how it is put right.
        <p className="hint" data-testid="settle-not-shared" style={{ margin: 0 }}>Some expenses aren&apos;t shared with you, often because they were added before you joined. If one should be, whoever added it can correct it.</p>
      )}
      {myDebts.map((p) => {
        const fit = fits[p.to] ?? null;
        // Keyed by what it owes and what fits, so a paid part or a refreshed limit starts the card afresh.
        return <DebtCard key={`${p.to}:${p.amount}:${fit ?? "?"}`} ledgerId={view.id} to={p.to} toName={name(p.to)} owed={BigInt(p.amount)} fits={fit === null ? null : BigInt(fit)}
          myPaying={myPaying} settings={settings} rpId={rpId} onPaid={(paid) => { setJustPaid({ to: name(p.to), amount: paid }); router.refresh(); }} />;
      })}
      {others.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
          {others.map((p) => <li key={`${p.from}${p.to}`} className="kv sub"><span>{name(p.from)} owes {name(p.to)}</span><span>{formatCkb(BigInt(p.amount))} CKB</span></li>)}
        </ul>
      )}
      {shown.length > 0 && (
        <section aria-label="Payments" style={{ display: "grid", gap: 4 }}>
          <strong style={{ fontSize: 14 }}>Payments</strong>
          {shown.map((s) => (
            <div key={s.id} className="kv sub" data-testid="settlement" data-status={s.status}><span>{name(s.from)} {s.status === "paid" ? "paid" : s.from === me ? "are paying" : "is paying"} {name(s.to)}</span><span>{formatCkb(BigInt(s.amount))} CKB · {s.status === "paid" ? "Paid" : "On its way"}</span></div>
          ))}
        </section>
      )}
      {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {error && <div className="alert" role="alert">{error}</div>}
      <section className="card" aria-label={editing ? "Correct an expense" : "Add an expense"} style={{ gap: 8 }} data-testid="expense-form">
        <strong>{editing ? "Correct this expense" : "Add an expense"}</strong>
        <label className="form-field"><span>What for</span><input value={description} maxLength={80} placeholder="Dinner and the train" onChange={(e) => setDescription(e.target.value)} /></label>
        <label className="form-field"><span>Amount (CKB)</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="form-field"><span>Paid by</span>
          <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>{view.members.map((m) => <option key={m.id} value={m.id}>{name(m.id)}</option>)}</select></label>
        <fieldset className="form-field" style={{ gap: 4 }}>
          <legend>Shared by</legend>
          <div role="radiogroup" aria-label="How it is shared" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 4 }}>
            <button type="button" role="radio" aria-checked={!exact} className="choice press" onClick={() => setExact(false)} data-testid="share-equal"><strong>Equally</strong></button>
            <button type="button" role="radio" aria-checked={exact} className="choice press" onClick={() => setExact(true)} data-testid="share-exact"><strong>Exact amounts</strong></button>
          </div>
          {view.members.map((m) => (
            <div key={m.id} style={{ display: "grid", gridTemplateColumns: exact ? "minmax(0, 1fr) 120px" : "1fr", gap: 8, alignItems: "center" }}>
              <label className="check-row">
                <input type="checkbox" checked={sharedBy.has(m.id)} onChange={(e) => { const n = new Set(sharedBy); if (e.target.checked) n.add(m.id); else n.delete(m.id); setSharedBy(n); }} />{name(m.id)}
              </label>
              {exact && sharedBy.has(m.id) && (
                <input inputMode="decimal" aria-label={`${name(m.id)}'s share (CKB)`} value={shareText[m.id] ?? ""} placeholder="0" data-testid="share-amount"
                  onChange={(e) => setShareText({ ...shareText, [m.id]: e.target.value })} style={{ height: 44, border: "var(--outline)", borderRadius: 12, padding: "0 10px", font: "inherit" }} />
              )}
            </div>
          ))}
          {exact && parsed !== null && (
            <span className="sub" data-testid="share-left">{exactTotal === parsed ? "The shares add up to the amount." : exactTotal < parsed ? `${formatCkb(parsed - exactTotal)} CKB still to share out` : `${formatCkb(exactTotal - parsed)} CKB more than the amount`}</span>
          )}
        </fieldset>
        {exactProblem && exactTotal > 0n && <p className="hint" style={{ margin: 0 }}>{exactProblem}</p>}
        <button type="button" className="btn second plain" disabled={Boolean(step) || !description.trim() || parsed === null || parsed <= 0n || sharedBy.size === 0 || exactProblem !== null} onClick={saveExpense}>{editing ? "Save changes" : "Add expense"}</button>
        {editing && <button type="button" className="btn second plain small" onClick={resetForm}>Cancel</button>}
      </section>
      {view.entries.length > 0 && (
        <section aria-label="Expenses" style={{ display: "grid", gap: 6 }}>
          <strong style={{ fontSize: 14 }}>Expenses</strong>
          {view.entries.map((e) => (
            <div key={e.id} style={{ display: "grid", gap: 4 }} data-testid="expense">
              <div className="kv sub"><span>{e.description} · {name(e.paidBy)} paid{e.shares ? " · exact shares" : ""}</span><span>{formatCkb(BigInt(e.amount))} CKB</span></div>
              {e.shares && <span className="sub" data-testid="expense-shares" style={{ fontSize: 12 }}>{e.sharedBy.map((id, i) => `${name(id)} ${formatCkb(BigInt(e.shares?.[i] ?? "0"))}`).join(" · ")}</span>}
              {canChange(e) && (removing === e.id ? (
                <span style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="sub">Remove it for everyone?</span>
                  <button type="button" className="btn second plain small" disabled={Boolean(step)} onClick={() => removeExpense(e.id)}>Yes, remove</button>
                  <button type="button" className="btn second plain small" onClick={() => setRemoving(null)}>Keep it</button>
                </span>
              ) : (
                <span style={{ display: "flex", gap: 8 }}>
                  <button type="button" className="btn second plain small" aria-label={`Correct ${e.description}`} onClick={() => startEdit(e)}>Correct</button>
                  <button type="button" className="btn second plain small" aria-label={`Remove ${e.description}`} onClick={() => { setRemoving(e.id); setError(null); }}>Remove</button>
                </span>
              ))}
            </div>
          ))}
          <span className="sub">Whoever added an expense can correct or remove it until someone pays toward the tab.</span>
        </section>
      )}
      <ShareTools url={inviteUrl} title={`Join ${view.title}`} heading="Invite friends" hint="Anyone with this link can join the tab and add expenses." />
    </main>
    </>
  );
}
