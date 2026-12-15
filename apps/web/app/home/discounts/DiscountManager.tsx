"use client";

import { DISCOUNT_CODE_PATTERN, DISCOUNT_MAX_PERCENT, formatAmount, normalizeDiscountCode, formatLocalMinor, formatLocalMoney, LOCAL_CURRENCIES } from "@tsunagu/core";
import { useState } from "react";
import { send } from "@/lib/send";
import type { DiscountCodeView } from "@/lib/discounts";
import { EmptyState } from "../../_ui/EmptyState";
import { LocalTime } from "../../_ui/LocalTime";

type Item = { id: string; title: string; pricedIn: string };

/** "10% off" or "¥500 off" or "5 CKB off". */
function offLine(c: Pick<DiscountCodeView, "kind" | "percent" | "amount" | "currency">): string {
  if (c.kind === "percent") return `${c.percent}% off`;
  if (c.currency === "ckb" || c.currency === "rusd") return `${formatAmount(BigInt(c.amount ?? "0"), c.currency)} off`;
  return `${formatLocalMoney(Number(formatLocalMinor(BigInt(c.amount ?? "0"), c.currency)), c.currency, "en-GB")} off`;
}

/** Make, pause and remove discount codes (ADR-221). Every change is saved at once. */
export function DiscountManager({ initial, items, pricedIn, rusd }: { initial: DiscountCodeView[]; items: Item[]; pricedIn: string[]; rusd: boolean }) {
  const [codes, setCodes] = useState(initial);
  /** The code whose Remove is waiting for a yes. */
  const [removing, setRemoving] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"percent" | "fixed">("percent");
  const [percent, setPercent] = useState("10");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(pricedIn[0] ?? "ckb");
  const [blockId, setBlockId] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [ends, setEnds] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const currencies = ["ckb", ...(rusd ? ["rusd"] : []), ...Object.keys(LOCAL_CURRENCIES)];
  const item = items.find((i) => i.id === blockId);
  // A fixed amount only works on items priced in the same money: say so before it is saved.
  const mismatch = kind === "fixed" && (item ? item.pricedIn !== currency : !pricedIn.includes(currency));

  async function reload() {
    const r = await send<{ codes: DiscountCodeView[] }>("/api/discounts", { method: "GET" });
    if (r.ok) setCodes(r.data.codes);
  }

  async function handleCreate() {
    setError(null); setSaved(null);
    // The code's shape is checked here first, in the same words the server uses, so a careless code
    // is refused at once without a round trip (the server still checks everything).
    if (!DISCOUNT_CODE_PATTERN.test(normalizeDiscountCode(code))) { setError("Use 3 to 20 letters, numbers or dashes, like SPRING10"); return; }
    setBusy(true);
    const r = await send<{ id: string }>("/api/discounts", { json: {
      code, kind, currency, ...(kind === "percent" ? { percent: Number(percent) } : { amount }),
      ...(blockId ? { blockId } : {}), maxUses: maxUses.trim() === "" ? null : Number(maxUses), ...(ends ? { expiresAt: ends } : {}),
    }, fallback: "The code wasn't saved. Try again." });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setSaved(`${code.trim().toUpperCase()} is ready. Share it however you like; buyers type it at checkout.`);
    setCode(""); setAmount(""); setMaxUses(""); setEnds("");
    await reload();
  }

  async function handleToggle(c: DiscountCodeView) {
    setError(null);
    const r = await send(`/api/discounts/${c.id}`, { method: "PATCH", json: { active: !c.active } });
    if (!r.ok) { setError(r.error); return; }
    setCodes(codes.map((x) => (x.id === c.id ? { ...x, active: !c.active } : x)));
  }

  async function handleRemove(c: DiscountCodeView) {
    setError(null);
    const r = await send(`/api/discounts/${c.id}`, { method: "DELETE" });
    if (!r.ok) { setError(r.error); return; }
    setRemoving(null);
    setCodes(codes.filter((x) => x.id !== c.id));
  }

  return (
    <>
      {items.length === 0 && <EmptyState cast="parcel" title="No shop items yet" testId="discounts-no-items"
        line="Codes take money off shop items. Add one first, then make a code for it." action={{ href: "/home/add", label: "Add a shop item" }} />}
      {codes.length > 0 && (
        <section className="block-list" aria-label="Your codes">
          <span className="sub">Your codes · {codes.length}</span>
          <ol>
            {codes.map((c) => {
              const ended = c.expiresAt !== null && Date.parse(c.expiresAt) <= Date.now();
              const usedUp = c.maxUses !== null && c.uses >= c.maxUses;
              return (
                <li key={c.id} className="card" style={{ gap: 6 }} data-testid="discount-code" data-code={c.code}>
                  <div className="kv"><strong className="display" style={{ letterSpacing: ".04em" }}>{c.code}</strong>
                    <span className="stamp">{!c.active ? "Paused" : ended ? "Ended" : usedUp ? "Used up" : "Live"}</span></div>
                  <span className="sub">{offLine(c)} the items · {c.blockTitle ? `only ${c.blockTitle}` : "every shop item"}</span>
                  <span className="sub" data-testid="discount-uses">{c.maxUses !== null ? `${c.uses} of ${c.maxUses} uses` : `${c.uses} ${c.uses === 1 ? "use" : "uses"}`}{c.expiresAt && <> · {ended ? "ended" : "ends"} <LocalTime iso={c.expiresAt} style="date" /></>}</span>
                  {removing === c.id ? (
                    // Asked in place, like removing a block: a browser dialog broke the page's look (creator audit B-14).
                    <div className="org-confirm" role="group" aria-label={`Remove ${c.code}?`} data-testid="discount-confirm-remove">
                      <strong>Remove {c.code}?</strong>
                      <span className="sub">Orders already paid with it keep their discount.</span>
                      <span className="org-confirm-buttons">
                        <button type="button" className="btn second plain small danger" onClick={() => void handleRemove(c)} data-testid="discount-remove-yes">Yes, remove it</button>
                        <button type="button" className="btn second plain small" onClick={() => setRemoving(null)}>Keep it</button>
                      </span>
                    </div>
                  ) : (
                    <div style={{ display: "flex", gap: 8 }}>
                      <button type="button" className="btn second plain small" onClick={() => void handleToggle(c)} data-testid="discount-toggle">{c.active ? "Pause" : "Turn back on"}</button>
                      <button type="button" className="btn second plain small danger" onClick={() => setRemoving(c.id)} data-testid="discount-remove">Remove</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {items.length > 0 && (
        <section className="card" style={{ gap: 10 }} aria-label="New code">
          <strong>New code</strong>
          <label className="form-field"><span>Code buyers type</span>
            <input value={code} maxLength={20} placeholder="SPRING10" autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={(e) => setCode(e.target.value)} data-testid="discount-new-code" style={{ textTransform: "uppercase" }} /></label>
          <div role="radiogroup" aria-label="What it takes off" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button type="button" role="radio" aria-checked={kind === "percent"} className="choice press" onClick={() => setKind("percent")}><strong>A percentage</strong></button>
            <button type="button" role="radio" aria-checked={kind === "fixed"} className="choice press" onClick={() => setKind("fixed")} data-testid="discount-kind-fixed"><strong>A fixed amount</strong></button>
          </div>
          {kind === "percent"
            ? <label className="form-field"><span>Percent off the items (1 to {DISCOUNT_MAX_PERCENT})</span><input inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value)} data-testid="discount-percent" /></label>
            : (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label className="form-field"><span>Amount off</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="discount-amount" /></label>
                <label className="form-field"><span>In</span>
                  <select value={currency} onChange={(e) => setCurrency(e.target.value)} data-testid="discount-currency">
                    {currencies.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}
                  </select></label>
              </div>
            )}
          {mismatch && <p className="hint" style={{ margin: 0 }} data-testid="discount-mismatch">{item ? `${item.title} is priced in ${item.pricedIn.toUpperCase()}` : `None of your items is priced in ${currency.toUpperCase()}`}: a fixed amount only works on items priced in the same money.</p>}
          <label className="form-field"><span>Works on</span>
            <select value={blockId} onChange={(e) => setBlockId(e.target.value)} data-testid="discount-item">
              <option value="">Every shop item</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
            </select></label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label className="form-field"><span>Most uses (optional)</span><input inputMode="numeric" value={maxUses} placeholder="No limit" onChange={(e) => setMaxUses(e.target.value)} data-testid="discount-max" /></label>
            <label className="form-field"><span>Last day (optional)</span><input type="date" value={ends} onChange={(e) => setEnds(e.target.value)} data-testid="discount-ends" /></label>
          </div>
          <p className="hint" style={{ margin: 0 }}>A code comes off the items, never the delivery fee. Tsunagu&apos;s 1% is on what the buyer pays, so it shrinks with the price. A code counts as used once its order is paid or being paid.</p>
          {error && <div className="alert" role="alert">{error}</div>}
          {saved && <p className="hint" role="status" data-testid="discount-saved" style={{ margin: 0 }}>{saved}</p>}
          <button type="button" className="btn" disabled={busy || code.trim().length < 3} onClick={() => void handleCreate()} data-testid="discount-create">{busy ? "Saving…" : "Make this code"}</button>
        </section>
      )}
    </>
  );
}
