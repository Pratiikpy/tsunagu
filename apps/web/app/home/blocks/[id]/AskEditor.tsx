"use client";

import { formatCkb, parseCkb, validateAskConfig, validateBlockTitle } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { Svg } from "../../../_ui/Svg";

interface Draft { title: string; price: string; daysToAnswer: number; maxOpen: number; creatorPledgeKey: string }
type Props = { id: string; status: "draft" | "live" | "hidden"; name: string; initial: Draft };

const DAYS = [1, 3, 7, 12];

/** Set up reply or refund (design board C_EditAsk), with a preview of what fans see. */
export function AskEditor({ id, status, name, initial }: Props) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [price, setPrice] = useState(formatCkb(BigInt(initial.price)).replace(/,/g, ""));
  const [days, setDays] = useState(initial.daysToAnswer);
  const [maxOpen, setMaxOpen] = useState(String(initial.maxOpen));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shannons = ((): bigint | null => { try { return parseCkb(price); } catch { return null; } })();
  const config = { price: shannons ?? 0n, daysToAnswer: days, maxOpen: Number(maxOpen), creatorPledgeKey: initial.creatorPledgeKey };
  const titleCheck = validateBlockTitle(title);
  const configCheck = shannons === null ? { ok: false as const, reason: "The price is a number of CKB, like 10" } : validateAskConfig(config);
  const problem = !titleCheck.ok ? titleCheck.reason : !configCheck.ok ? configCheck.reason : null;

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await fetch(`/api/blocks/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, config: { ...config, price: config.price.toString() }, status: nextStatus }),
    }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    if (!r?.ok) { setBusy(false); setError(j.error ?? "That didn't save. Check your connection and try again."); return; }
    router.push("/home");
    router.refresh();
  }
  async function handleRemove() {
    setBusy(true);
    const r = await fetch(`/api/blocks/${id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) { setBusy(false); setError("That didn't work. Try again."); return; }
    router.push("/home");
    router.refresh();
  }

  return (
    <div className="phone">
      <header className="edit-scene">
        <img src="/art/boardcedittip-1.svg" alt="" />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={EDIT[0]} /></Link>
        <div className="edit-title"><h1 className="display">Reply or refund</h1><span lang="ja">こたえる</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        <label className="form-field"><span>Block title</span><input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label className="form-field"><span>Price per question (CKB)</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
          <label className="form-field"><span>Open at once</span><input inputMode="numeric" value={maxOpen} onChange={(e) => setMaxOpen(e.target.value)} /></label>
        </div>
        <fieldset className="form-field">
          <legend>Days to answer</legend>
          <div className="amount-grid" role="group" aria-label="Days to answer">
            {DAYS.map((d) => <button key={d} type="button" className="amount press" aria-pressed={days === d} onClick={() => setDays(d)}>{d} day{d === 1 ? "" : "s"}</button>)}
          </div>
        </fieldset>
        <div className="card" style={{ gap: 6 }}>
          <span className="sub">You&apos;re paid when you answer. Until then the money is held. Miss the deadline and it goes back to the asker by itself.</span>
        </div>
        <div className="preview" aria-label="What fans see">
          <span className="sub" style={{ display: "flex", alignItems: "center", gap: 6 }}><Svg svg={EDIT[1]} />What fans see</span>
          <div className="card" style={{ gap: 6 }}>
            <strong className="display" style={{ fontSize: 15 }}>{title || "Untitled"}</strong>
            <span className="sub">Answered in {days} day{days === 1 ? "" : "s"} or your money back</span>
            <span className="pill" style={{ alignSelf: "flex-start" }}>Ask · {shannons !== null ? formatCkb(shannons) : "?"} CKB</span>
          </div>
        </div>
        {(error ?? problem) && <div className="alert" role="alert">{error ?? problem}</div>}
        <button type="button" className="btn" disabled={busy || Boolean(problem)} onClick={() => handleSave("live")}>
          {status === "live" ? "Save reply or refund" : "Save and put it on my page"}<Svg svg={EDIT[2]} />
        </button>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {status === "live" && <button type="button" className="btn second plain" disabled={busy} onClick={() => handleSave("hidden")}>Hide from page</button>}
          <button type="button" className="btn second plain" disabled={busy} onClick={handleRemove} style={{ gridColumn: status === "live" ? undefined : "1 / -1" }}>Remove</button>
        </div>
        <p className="hint">{name}&apos;s open questions keep their deadlines, whatever you change here.</p>
      </main>
    </div>
  );
}
