"use client";

import { formatCkb, validateAskConfig, validateBlockTitle, type RequestKind, ASSET_INFO } from "@tsunagu/core";
import type { LocalPricing } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatAmount, type AssetId } from "@tsunagu/core";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { LocalTime } from "../../../_ui/LocalTime";
import { Svg } from "../../../_ui/Svg";
import { usePriceUnit } from "../../../_ui/PriceUnit";

interface Draft {
  title: string; price: string; daysToAnswer: number; maxOpen: number; creatorPledgeKey: string;
  kind: RequestKind; sessionMinutes: number; slots: string[];
}
type Props = { id: string; local?: LocalPricing | null; status: "draft" | "live" | "hidden"; name: string; initial: Draft; asset: AssetId; rusdAvailable: boolean };

const DAYS = [1, 3, 7, 12];
const SESSION_MINUTES = [15, 30, 60, 90];
/** What each kind is called, what the creator delivers, and what a fan pays for. */
const KIND: Record<RequestKind, { label: string; unit: string; deliver: string; promise: (days: number) => string }> = {
  question: { label: "Question", unit: "question", deliver: "answer", promise: (d) => `Answered in ${d} day${d === 1 ? "" : "s"} or your money back` },
  commission: { label: "Commission", unit: "commission", deliver: "deliver", promise: (d) => `Delivered in ${d} day${d === 1 ? "" : "s"} or your money back` },
  booking: { label: "Booking", unit: "session", deliver: "hold the session", promise: () => "Pick a time. Paid once the session happens" },
};

/** Set up reply or refund (design board C_EditAsk), with a preview of what fans see. */
export function AskEditor({ asset: initialAsset, rusdAvailable, id, local, status, name, initial }: Props) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const fmt = (v: bigint) => formatAmount(v, asset);
  const pu = usePriceUnit(local, { ckbExample: "10" }, asset);
  const [price, setPrice] = useState(() => pu.initialText(initial.price, "price"));
  const [days, setDays] = useState(initial.daysToAnswer);
  const [maxOpen, setMaxOpen] = useState(String(initial.maxOpen));
  const [kind, setKindState] = useState<RequestKind>(initial.kind);
  // An untouched default title follows the kind; a title the creator wrote stays.
  const defaultTitle = (k: RequestKind) => (k === "booking" ? `Book a session with ${name}` : k === "commission" ? `Commission ${name}` : `Ask ${name} anything`);
  function setKind(next: RequestKind) {
    setTitle((t) => (t === defaultTitle(kind) ? defaultTitle(next) : t));
    setKindState(next);
  }
  const [sessionMinutes, setSessionMinutes] = useState(initial.sessionMinutes);
  const [slots, setSlots] = useState<string[]>(initial.slots);
  const [newSlot, setNewSlot] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shannons = ((): bigint | null => { return pu.parse(price); })();
  const config = { kind, sessionMinutes, slots, price: shannons ?? 0n, daysToAnswer: days, maxOpen: Number(maxOpen), creatorPledgeKey: initial.creatorPledgeKey };
  const k = KIND[kind];
  function handleAddSlot() {
    // The input is in the creator's own time zone; slots are stored as UTC instants.
    const t = new Date(newSlot);
    if (Number.isNaN(t.getTime())) return;
    const iso = t.toISOString();
    setSlots((s) => (s.includes(iso) ? s : [...s, iso].sort()));
    setNewSlot("");
  }
  const titleCheck = validateBlockTitle(title);
  const configCheck = shannons === null ? { ok: false as const, reason: pu.problem } : validateAskConfig(config, undefined, ASSET_INFO[asset].symbol);
  const problem = !titleCheck.ok ? titleCheck.reason : !configCheck.ok ? configCheck.reason : null;

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await fetch(`/api/blocks/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, asset, config: { ...config, price: config.price.toString(), local: pu.local({ price }) }, status: nextStatus }),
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
        <div className="edit-title"><h1 className="display">Paid on delivery</h1><span lang="ja">こたえる</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        <fieldset className="form-field">
          <legend>What fans ask for</legend>
          <div className="amount-grid three" role="group" aria-label="What fans ask for">
            {(Object.keys(KIND) as RequestKind[]).map((key) => (
              <button key={key} type="button" className="amount press" aria-pressed={kind === key} onClick={() => setKind(key)}>{KIND[key].label}</button>
            ))}
          </div>
        </fieldset>
        <label className="form-field"><span>Block title</span><input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} legend="People pay in" />}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {pu.select}
        <label className="form-field"><span>Price per {k.unit} ({pu.label})</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        {pu.today(price) && <p className="hint">{pu.today(price)}</p>}
          <label className="form-field"><span>Open at once</span><input inputMode="numeric" value={maxOpen} onChange={(e) => setMaxOpen(e.target.value)} /></label>
        </div>
        {kind === "booking" ? (
          <>
            <fieldset className="form-field">
              <legend>Session length</legend>
              <div className="amount-grid" role="group" aria-label="Session length">
                {SESSION_MINUTES.map((m) => <button key={m} type="button" className="amount press" aria-pressed={sessionMinutes === m} onClick={() => setSessionMinutes(m)}>{m} min</button>)}
              </div>
            </fieldset>
            <div className="form-field">
              <span>Times you offer (your time zone; up to 11 days ahead)</span>
              <div style={{ display: "flex", gap: 8 }}>
                <input type="datetime-local" aria-label="New time" value={newSlot} onChange={(e) => setNewSlot(e.target.value)} style={{ flexGrow: 1, minWidth: 0 }} />
                <button type="button" className="btn second plain small" disabled={!newSlot} onClick={handleAddSlot}>Add time</button>
              </div>
              {slots.length > 0 && (
                <ul aria-label="Times on offer" className="slot-list">
                  {slots.map((s) => (
                    <li key={s}><LocalTime iso={s} /><button type="button" className="see-all" onClick={() => setSlots((all) => all.filter((x) => x !== s))} aria-label="Remove this time">Remove</button></li>
                  ))}
                </ul>
              )}
            </div>
            <div className="card" style={{ gap: 6 }}>
              <span className="sub">Each time can be booked by one person. You&apos;re paid when you mark the session done, any time after it starts and up to a day after it ends. Can&apos;t make it? Say so, and the money goes straight back.</span>
            </div>
          </>
        ) : (
          <>
            <fieldset className="form-field">
              <legend>Days to {k.deliver}</legend>
              <div className="amount-grid" role="group" aria-label={`Days to ${k.deliver}`}>
                {DAYS.map((d) => <button key={d} type="button" className="amount press" aria-pressed={days === d} onClick={() => setDays(d)}>{d} day{d === 1 ? "" : "s"}</button>)}
              </div>
            </fieldset>
            <div className="card" style={{ gap: 6 }}>
              <span className="sub">{kind === "commission"
                ? "You're paid when you deliver: a message and, if you like, a file. Until then the money is held. Miss the deadline and it goes back by itself."
                : "You're paid when you answer. Until then the money is held. Miss the deadline and it goes back to the asker by itself."}</span>
            </div>
          </>
        )}
        <div className="preview" aria-label="What fans see">
          <span className="sub" style={{ display: "flex", alignItems: "center", gap: 6 }}><Svg svg={EDIT[1]} />What fans see</span>
          <div className="card" style={{ gap: 6 }}>
            <strong className="display" style={{ fontSize: 15 }}>{title || "Untitled"}</strong>
            <span className="sub">{k.promise(days)}</span>
            <span className="pill" style={{ alignSelf: "flex-start" }}>{k.label} · {shannons !== null ? fmt(shannons) : `? ${asset === "ckb" ? "CKB" : "RUSD"}`}</span>
          </div>
        </div>
        {(error ?? problem) && <div className="alert" role="alert">{error ?? problem}</div>}
        <button type="button" className="btn" disabled={busy || Boolean(problem)} onClick={() => handleSave("live")}>
          {status === "live" ? `Save ${k.label.toLowerCase()}` : "Save and put it on my page"}<Svg svg={EDIT[2]} />
        </button>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {status === "live" && <button type="button" className="btn second plain" disabled={busy} onClick={() => handleSave("hidden")}>Hide from page</button>}
          <button type="button" className="btn second plain" disabled={busy} onClick={handleRemove} style={{ gridColumn: status === "live" ? undefined : "1 / -1" }}>Remove</button>
        </div>
        <p className="hint">{name}&apos;s open requests keep their deadlines and times, whatever you change here.</p>
      </main>
    </div>
  );
}
