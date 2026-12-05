"use client";

import { SPLIT_MAX_COLLABORATORS } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

const KIND: Record<string, string> = { tip: "Tip jar", shop_item: "Shop item", unlock: "Unlock", group_order: "Group order", goal: "Goal", ask: "Reply or refund", membership: "Membership" };

type Props = { me: string; initial: { recipients: Array<{ handle: string; percent: number }>; blockIds: string[] }; blocks: Array<{ id: string; title: string; type: string }> };

/** Split with friends (C_EditSplit): who shares, how much, and on which blocks. */
export function SplitEditor({ me, initial, blocks }: Props) {
  const router = useRouter();
  const [people, setPeople] = useState(initial.recipients.length ? initial.recipients.map((r) => ({ handle: r.handle, percent: String(r.percent) })) : [{ handle: "", percent: "30" }]);
  const [picked, setPicked] = useState<Set<string>>(new Set(initial.blockIds));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const shared = people.reduce((t, p) => t + (Number(p.percent) || 0), 0);
  const mine = Math.round((100 - shared) * 100) / 100;
  const set = (i: number, change: Partial<{ handle: string; percent: string }>) => { setSaved(false); setPeople(people.map((p, j) => (j === i ? { ...p, ...change } : p))); };

  async function handleSave() {
    setBusy(true); setError(null); setSaved(false);
    const names = people.map((p) => p.handle.trim().replace(/^tsunagu\//, "").toLowerCase()).filter(Boolean);
    const bad = names.find((n) => !/^[a-z0-9_]{3,30}$/.test(n));
    const check = bad ? { missing: [bad] } : (await (await fetch(`/api/handles/check?names=${encodeURIComponent(names.join(","))}`).catch(() => null))?.json().catch(() => null)) as { missing?: string[]; noPocket?: string[] } | null;
    if (check?.missing?.length) { setBusy(false); setError(`No one has the name tsunagu/${check.missing[0]}`); return; }
    if (check?.noPocket?.length) { setBusy(false); setError(`tsunagu/${check.noPocket[0]} hasn't set up a pocket yet, so their share couldn't be sent. Ask them to open Tsunagu first.`); return; }
    const r = await fetch("/api/splits", {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ recipients: people.filter((p) => p.handle.trim()).map((p) => ({ handle: p.handle, percent: Number(p.percent) })), blockIds: [...picked] }),
    }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!r?.ok) { setError(j.error ?? "That didn't save. Try again."); return; }
    setSaved(true);
    router.refresh();
  }

  return (
    <div className="phone">
      <main className="pocket-body" style={{ gap: 14 }}>
        <Link href="/home" className="see-all">← My page</Link>
        <h1 className="display" style={{ margin: 0, fontSize: 24 }}>Split with friends <span lang="ja" className="sub" style={{ fontSize: 14 }}>わける</span></h1>
        <div className="card" style={{ gap: 10 }}>
          <div className="kv"><span><strong>{me} (you)</strong><span className="sub" style={{ display: "block" }}>Paid to this pocket</span></span><strong data-testid="split-mine">{mine}%</strong></div>
          {people.map((p, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 90px auto", gap: 8, alignItems: "end" }}>
              <label className="form-field"><span>Collaborator&apos;s Tsunagu name</span><input aria-label={`Collaborator ${i + 1}`} value={p.handle} placeholder="yui" onChange={(e) => set(i, { handle: e.target.value })} /></label>
              <label className="form-field"><span>%</span><input aria-label={`Share ${i + 1}`} inputMode="decimal" value={p.percent} onChange={(e) => set(i, { percent: e.target.value })} /></label>
              {people.length > 1 && <button type="button" className="btn second plain small" onClick={() => setPeople(people.filter((_, j) => j !== i))}>Remove</button>}
            </div>
          ))}
          <div className="kv"><span className="sub">Total</span><strong>{Math.round((mine + shared) * 100) / 100}%</strong></div>
          {people.length < SPLIT_MAX_COLLABORATORS && <button type="button" className="btn second plain small" onClick={() => setPeople([...people, { handle: "", percent: "10" }])}>Add a collaborator</button>}
        </div>
        <fieldset className="form-field" style={{ gap: 8 }}>
          <legend>Use this split on</legend>
          {blocks.length === 0 && <span className="sub">Add a block first; then choose which ones share their earnings.</span>}
          {blocks.map((b) => (
            <label key={b.id} className="choice" style={{ alignItems: "center" }}>
              <input type="checkbox" checked={picked.has(b.id)} onChange={(e) => { setSaved(false); const next = new Set(picked); if (e.target.checked) next.add(b.id); else next.delete(b.id); setPicked(next); }} />
              <span className="grow"><strong>{b.title}</strong><span className="sub" style={{ display: "block" }}>{KIND[b.type] ?? b.type}</span></span>
            </label>
          ))}
        </fieldset>
        <p className="hint">Each share is sent from your pocket as its own payment the next time it&apos;s open, so one can land while another is still waiting. Each arrives less the 1% network fee. Receipts show every share.</p>
        {error && <div className="alert" role="alert">{error}</div>}
        {saved && <p className="hint" role="status" data-testid="split-saved">Saved. New sales on the chosen blocks are split this way.</p>}
        <button type="button" className="btn" disabled={busy} onClick={handleSave}>Save split</button>
      </main>
    </div>
  );
}
