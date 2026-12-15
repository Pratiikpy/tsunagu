"use client";

import Link from "next/link";
import { SPLIT_MAX_COLLABORATORS } from "@tsunagu/core";
import { useRouter } from "next/navigation";
import { EditHeader } from "../../_ui/Scene";
import { useState } from "react";
import { send } from "@/lib/send";

const KIND: Record<string, string> = { tip: "Tip jar", shop_item: "Shop item", unlock: "Unlock", group_order: "Group order", goal: "Goal", ask: "Reply or refund", membership: "Membership", api_access: "Access for apps" };

type Props = { me: string; initial: { recipients: Array<{ handle: string; percent: number }>; blockIds: string[] }; blocks: Array<{ id: string; title: string; type: string }> };

/** Split with friends (C_EditSplit): who shares, how much, and on which blocks. */
export function SplitEditor({ me, initial, blocks }: Props) {
  const router = useRouter();
  const [people, setPeople] = useState(initial.recipients.length ? initial.recipients.map((r) => ({ handle: r.handle, percent: String(r.percent) })) : [{ handle: "", percent: "" }]);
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
    if (check?.noPocket?.length) { setBusy(false); setError(`tsunagu/${check.noPocket[0]} hasn't set up a pocket yet, so they can't be paid a share. Nothing was saved; ask them to open Tsunagu first.`); return; }
    const r = await send("/api/splits", { method: "PUT", json: { recipients: people.filter((p) => p.handle.trim()).map((p) => ({ handle: p.handle, percent: Number(p.percent) })), blockIds: [...picked] }, fallback: "That didn't save. Try again." });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setSaved(true);
    router.refresh();
  }

  return (
    <div className="phone">
      <EditHeader art="/art/boardceditsplit-1.svg" bg="var(--fuji-light)" back={{ href: "/home", label: "Back to My page" }} title="Split earnings" jp="わける" />
      <main className="pocket-body" style={{ gap: 14, borderTop: 0 }}>
        <div className="card" style={{ gap: 10 }}>
          <div className="kv"><span><strong>{me} (you)</strong><span className="sub" style={{ display: "block" }}>Paid to this pocket</span></span><strong data-testid="split-mine">{shared > 0 ? `${mine}%` : "100%"}</strong></div>
          {people.map((p, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 116px auto", gap: 8, alignItems: "end" }}>
              <label className="form-field"><span>Collaborator&apos;s Tsunagu name</span><input aria-label={`Collaborator's Tsunagu name (${i + 1})`} value={p.handle} placeholder="yui" onChange={(e) => set(i, { handle: e.target.value })} /></label>
              <label className="form-field split-share"><span>Their share</span><span className="split-percent"><input aria-label={`Their share (${i + 1})`} inputMode="decimal" value={p.percent} onChange={(e) => set(i, { percent: e.target.value })} /><span aria-hidden="true">%</span></span></label>
              {people.length > 1 && <button type="button" className="btn second plain small" onClick={() => setPeople(people.filter((_, j) => j !== i))}>Remove</button>}
            </div>
          ))}
          <div className="kv"><span className="sub">Total</span><strong>{Math.round((mine + shared) * 100) / 100}%</strong></div>
          {people.length < SPLIT_MAX_COLLABORATORS && <button type="button" className="btn second plain small" onClick={() => setPeople([...people, { handle: "", percent: "10" }])}>Add a collaborator</button>}
        </div>
        <fieldset className="form-field" style={{ gap: 8 }}>
          <legend>Use this split on</legend>
          {blocks.length === 0 && <span className="sub"><Link href="/home/add">Add a block</Link> first; then choose which ones share their earnings.</span>}
          {blocks.map((b) => (
            <label key={b.id} className="choice split-block" style={{ alignItems: "center" }}>
              <span className="grow"><strong>{b.title}</strong><span className="sub" style={{ display: "block" }}>{KIND[b.type] ?? b.type}</span></span>
              <span className="switch">
                <input type="checkbox" checked={picked.has(b.id)} onChange={(e) => { setSaved(false); const next = new Set(picked); if (e.target.checked) next.add(b.id); else next.delete(b.id); setPicked(next); }} />
                <span className="track" aria-hidden="true" />
              </span>
            </label>
          ))}
        </fieldset>
        <p className="hint">Each share goes out from your pocket as its own payment while Tsunagu is open, so one can arrive before another. Each arrives less Tsunagu&apos;s 1% fee, and receipts show every share.</p>
        {error && <div className="alert" role="alert">{error}</div>}
        {saved && <p className="hint" role="status" data-testid="split-saved">Saved. New sales on the chosen blocks are split this way.</p>}
        <button type="button" className="btn" disabled={busy} onClick={handleSave}>Save split</button>
      </main>
    </div>
  );
}
