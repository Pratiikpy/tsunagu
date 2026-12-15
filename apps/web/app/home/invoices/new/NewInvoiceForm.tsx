"use client";

import { formatAmount, INVOICE_CONTACT_MAX, INVOICE_DUE_DAYS, INVOICE_MAX_LINES, invoiceTotal, parseCkb, validateInvoiceDraft } from "@tsunagu/core";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LocalTime } from "../../../_ui/LocalTime";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { EditHeader } from "../../../_ui/Scene";
import type { AssetId } from "@tsunagu/core";
import { send } from "@/lib/send";
import { LocalPrice } from "../../../_ui/LocalPrice";

/** The contact field counts its characters only from here, two thirds of the way to the limit. */
const CONTACT_COUNT_FROM = Math.floor((INVOICE_CONTACT_MAX * 2) / 3);

interface Line { description: string; quantity: string; unitPrice: string }
const DAY_MS = 86_400_000;
const ckb = (t: string): bigint | null => { try { return parseCkb(t); } catch { return null; } };

/** New invoice (C_NewInvoice): who, what, items, a note and when it is due. */
export function NewInvoiceForm({ rusdAvailable }: { rusdAvailable: boolean }) {
  const router = useRouter();
  const [client, setClient] = useState("");
  const [contact, setContact] = useState("");
  const [title, setTitle] = useState("");
  const [lines, setLines] = useState<Line[]>([{ description: "", quantity: "1", unitPrice: "" }]);
  const [note, setNote] = useState("");
  const [dueDays, setDueDays] = useState<number>(7);
  const [busy, setBusy] = useState(false);
  const [asset, setAsset] = useState<AssetId>("ckb");
  const sym = asset === "ckb" ? "CKB" : "RUSD";
  const fmt = (v: bigint) => formatAmount(v, asset);
  const [error, setError] = useState<string | null>(null);
  const parsed = lines.map((l) => ({ description: l.description.trim(), quantity: Number(l.quantity), unitPrice: ckb(l.unitPrice) }));
  const ready = parsed.every((l) => l.unitPrice !== null) ? parsed.map((l) => ({ ...l, unitPrice: l.unitPrice as bigint })) : null;
  const total = ready ? invoiceTotal(ready.filter((l) => Number.isInteger(l.quantity) && l.quantity > 0)) : 0n;
  const check = ready ? validateInvoiceDraft({ client, title, note, dueDays, lines: ready }, sym) : { ok: false as const, reason: `Item prices are numbers of ${sym}, like 400 or 2.5` };
  const setLine = (i: number, change: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...change } : l)));

  async function handleSend() {
    if (!check.ok) { setError(check.reason); return; }
    setBusy(true); setError(null);
    const r = await send<{ id?: string }>("/api/invoices", { json: { client, contact, title, note, dueDays, asset, lines: lines.map((l) => ({ description: l.description, quantity: Number(l.quantity), unitPrice: l.unitPrice })) }, fallback: "That invoice wasn't made. Try again." });
    if (!r.ok || !r.data.id) { setBusy(false); setError(r.ok ? "That invoice wasn't made. Try again." : r.error); return; }
    router.push(`/home/invoices/${r.data.id}`);
  }

  return (
    <div className="phone">
      <EditHeader art="/art/boardcnewinvoice-1.svg" bg="var(--yuzu-light)" back={{ href: "/home/invoices", label: "Back to Invoices" }} title="New invoice" jp="せいきゅう" />
      <main className="pocket-body" style={{ gap: 14, borderTop: 0 }}>
        <label className="form-field"><span>Client</span><input value={client} maxLength={80} placeholder="Kumo Stationery" onChange={(e) => setClient(e.target.value)} /></label>
        <label className="form-field"><span>Client contact (optional, only you see it)</span><input value={contact} maxLength={INVOICE_CONTACT_MAX} aria-describedby={contact.length >= CONTACT_COUNT_FROM ? "contact-limit" : undefined} onChange={(e) => setContact(e.target.value)} />
          {/* The count shows as the limit nears, not under an empty optional field (creator audit B-24). */}
          {contact.length >= CONTACT_COUNT_FROM && <span id="contact-limit" className="field-note" data-testid="contact-limit">{contact.length} of {INVOICE_CONTACT_MAX} characters</span>}</label>
        <label className="form-field"><span>What it&apos;s for</span><input value={title} maxLength={80} placeholder="Spring sticker sheet designs" onChange={(e) => setTitle(e.target.value)} /></label>
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} legend="Paid in" />}
        <fieldset className="form-field" style={{ gap: 8 }}>
          <legend>Items</legend>
          {lines.map((l, i) => (
            <div key={i} className="card" style={{ gap: 8 }} data-testid="invoice-line">
              <label className="form-field"><span>Item {i + 1}</span><input value={l.description} maxLength={120} onChange={(e) => setLine(i, { description: e.target.value })} /></label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr auto", gap: 8, alignItems: "end" }}>
                <label className="form-field"><span>Qty</span><input inputMode="numeric" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></label>
                <label className="form-field"><span>Price each ({sym})</span><input inputMode="decimal" value={l.unitPrice} onChange={(e) => setLine(i, { unitPrice: e.target.value })} /></label>
                {lines.length > 1 && <button type="button" className="btn second plain small" style={{ height: 48 }} onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button>}
              </div>
            </div>
          ))}
          {lines.length < INVOICE_MAX_LINES && <button type="button" className="btn second plain small" onClick={() => setLines([...lines, { description: "", quantity: "1", unitPrice: "" }])}>Add an item</button>}
        </fieldset>
        <div className="kv"><strong>Total</strong><strong className="display" data-testid="invoice-total">{fmt(total)}</strong></div>
        {total > 0n && <p className="sub" style={{ margin: 0, textAlign: "right" }} data-testid="invoice-total-local"><LocalPrice shannons={total} asset={asset} suffix=" today" /></p>}
        <label className="form-field"><span>Note to client (optional)</span><textarea rows={2} maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <fieldset className="form-field">
          <legend>Due in</legend>
          <div className="amount-grid" role="group" aria-label="Due in">
            {INVOICE_DUE_DAYS.map((d) => <button key={d} type="button" className="amount press" aria-pressed={dueDays === d} onClick={() => setDueDays(d)}>{d} days</button>)}
          </div>
          <span className="sub">Due <LocalTime iso={new Date(Date.now() + dueDays * DAY_MS).toISOString()} style="date" />. They pay from a link, and you&apos;re paid the moment they do.</span>
        </fieldset>
        {/* Once the basics are filled in, say what still blocks sending instead of a silent grey button. */}
        {!error && !check.ok && client.trim() && title.trim() && lines.some((l) => l.description.trim() || l.unitPrice) && <p className="hint" data-testid="invoice-problem">{check.reason}</p>}
        {error && <div className="alert" role="alert">{error}</div>}
        <button type="button" className="btn" disabled={busy || !check.ok} onClick={handleSend}>Create invoice · {fmt(total)}</button>
      </main>
    </div>
  );
}
