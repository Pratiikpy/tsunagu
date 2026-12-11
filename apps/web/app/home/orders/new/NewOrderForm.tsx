"use client";

import { SceneImg, tileVar } from "../../../_ui/SceneArt";
import { formatLocalMinor, formatLocalMoney, parseLocal, amountInputProblem, ASSET_INFO, formatAmount, MAX_HOLD_DAYS, formatCkb, parseJoinSetup, platformFee, validateGroupOrderDraft, wholeNumberProblem, type AssetId } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { startGroupOrder } from "@/lib/group-order-client";
import { getPocket, heldToken, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { ICONS as NEW } from "../../../_boards/V3NewOrder";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { Svg } from "../../../_ui/Svg";
import { LocalTime } from "../../../_ui/LocalTime";
import { friendlyError, PersonError } from "@/lib/person-error";
import { LocalPrice } from "../../../_ui/LocalPrice";
import { usePriceUnit } from "../../../_ui/PriceUnit";

const DAYS = [3, 5, 7, 12];
const DAY_MS = 86_400_000;


/** Start a group order (design board V3NewOrder). */
export function NewOrderForm({ settings, rpId }: { settings: PocketSettings; rpId: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [target, setTarget] = useState("10");
  const [days, setDays] = useState(5);
  const [asset, setAsset] = useState<AssetId>("ckb");
  // What she asks each joiner (ADR-192).
  const [optionLabel, setOptionLabel] = useState("Size");
  const [optionsText, setOptionsText] = useState("");
  const [contactPrompt, setContactPrompt] = useState("");
  const [maxPer, setMaxPer] = useState(1);
  const sym = ASSET_INFO[asset].symbol;
  // Her own money is allowed; the price is fixed in the order's asset when it is published (ADR-223).
  const pu = usePriceUnit(null, { noun: "The price", ckbExample: "35", payer: "Joiners", fixedAtPublish: true }, asset);
  const ckb = (t: string): bigint | null => pu.parse(t);
  const fmt = (v: bigint) => formatAmount(v, asset);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const unitPrice = ckb(price) ?? 0n;
  const people = /^\d+$/.test(target.trim()) ? Number.parseInt(target.trim(), 10) : Number.NaN;
  const deadlineMs = Date.now() + days * DAY_MS;
  // What was typed is checked as typed first, so a refusal names what is wrong with it (QA area D, L-1, L-2).
  const joinRaw = { options: optionsText.split(",").map((o) => o.trim()).filter(Boolean), optionLabel, contactPrompt, maxPerJoiner: maxPer };
  const joinCheck = parseJoinSetup(joinRaw);
  const typed = (pu.unit === "ckb" ? amountInputProblem(price) : ckb(price) === null ? pu.problem : null) ?? wholeNumberProblem(target) ?? ("error" in joinCheck ? joinCheck.error : null);
  const check = typed ? { ok: false as const, reason: typed } : validateGroupOrderDraft({ title, description, unitPrice, target: Number.isFinite(people) ? people : 0, deadlineMs }, Date.now(), sym);
  const total = Number.isFinite(people) && unitPrice > 0n ? unitPrice * BigInt(people) : 0n;
  const ownMinor = (() => { try { return pu.unit === "ckb" ? null : parseLocal(price, pu.unit); } catch { return null; } })();
  const own = (m: bigint) => formatLocalMoney(Number(formatLocalMinor(m, pu.unit)), pu.unit, "en-GB");
  const ownTotal = ownMinor !== null && total > 0n ? `${people} × ${own(ownMinor)} = ${own(ownMinor * BigInt(people))}` : null;
  const youGet = total > 0n ? platformFee(total, settings.platformFeeBasisPoints).payeeAmount : 0n;
  const closes = <LocalTime iso={new Date(Math.floor(deadlineMs / 60_000) * 60_000).toISOString()} style="weekdayDateTime" />;

  async function handlePublish() {
    if (!check.ok) { setError(check.reason); return; }
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new PersonError("Set up your pocket first: that is where the order's money is held.");
      setStep("Publishing…");
      if (asset !== "ckb" && !heldToken(pocket, "rusd")) throw new PersonError("Add RUSD to your pocket first: that is where the order's RUSD is held.");
      const { id } = await startGroupOrder(pocket, { title: title.trim(), description: description.trim(), unitPrice, target: people, deadlineMs, asset, join: joinRaw, local: pu.local({ unitPrice: price }) });
      router.push(`/home/orders/${id}/share`);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  return (
    <div className="phone">
      <header className="edit-scene" style={{ backgroundColor: "var(--sakura-light)", ...tileVar("/art/boardv3neworder-1.svg") }}>
        <SceneImg art="/art/boardv3neworder-1.svg" />
        <Link href="/home/add" aria-label="Back" className="round-btn press top-left"><Svg svg={NEW[0]} /></Link>
        <div className="edit-title"><h1 className="display">New group order</h1><span lang="ja">みんなで買う</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        <label className="form-field"><span>What are you ordering?</span>
          <input value={title} maxLength={60} placeholder="Sticker sheet set, batch 3" onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="form-field"><span>A few words for joiners (optional)</span>
          <textarea rows={2} maxLength={280} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        {settings.rusd && <AssetChoice asset={asset} onChange={setAsset} legend="Joiners pay in" />}
        {pu.select}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label className="form-field"><span>Price per person ({pu.label})</span>
            <input inputMode="decimal" value={price} placeholder="35" onChange={(e) => setPrice(e.target.value)} /></label>
          <label className="form-field"><span>People needed</span>
            <input inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
        </div>
        {pu.today(price) && <p className="hint" style={{ margin: 0 }} data-testid="order-today">{pu.today(price)}</p>}
        <fieldset className="form-field join-ask" data-testid="join-ask">
          <legend>What you ask each joiner</legend>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr)", gap: 10 }}>
            <label className="form-field"><span>Choice</span>
              <input value={optionLabel} maxLength={30} onChange={(e) => setOptionLabel(e.target.value)} /></label>
            <label className="form-field"><span>Options, with commas (optional)</span>
              <input value={optionsText} placeholder="S, M, L" onChange={(e) => setOptionsText(e.target.value)} data-testid="join-options" /></label>
          </div>
          <label className="form-field"><span>A question for each joiner (optional)</span>
            <input value={contactPrompt} maxLength={120} placeholder="Where should I send it?" onChange={(e) => setContactPrompt(e.target.value)} data-testid="join-prompt" /></label>
          <label className="form-field"><span>Most one person can take</span>
            <select value={maxPer} onChange={(e) => setMaxPer(Number(e.target.value))} data-testid="join-max">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => <option key={v} value={v}>{v === 1 ? "1 each" : `Up to ${v}`}</option>)}
            </select></label>
          <span className="sub" style={{ paddingLeft: 4 }}>Places count what people take: someone taking 2 fills 2 of your {Number.isFinite(people) ? people : ""}. Answers are for you only; you can download them as a sheet.</span>
        </fieldset>
        <fieldset className="form-field">
          <legend>Closes in</legend>
          <div className="amount-grid" role="group" aria-label="Closes in">
            {DAYS.map((d) => <button key={d} type="button" className="amount press" aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>)}
          </div>
          <span className="sub" style={{ paddingLeft: 4 }}>{MAX_HOLD_DAYS} days at most: that&apos;s how long money can stay safely held.</span>
        </fieldset>
        <div className="card" style={{ gap: 6 }}>
          <span className="sub">If it fills, you get</span>
          {/* Priced in her own money, the sum leads in it; the asset amount follows, as it will be fixed. */}
          {ownTotal && <strong className="display" style={{ fontSize: 20 }} data-testid="order-total-own">{ownTotal}</strong>}
          <strong className={ownTotal ? undefined : "display"} style={{ fontSize: ownTotal ? 14 : 20 }} data-testid="order-total">{total > 0n ? `${people} × ${formatCkb(unitPrice)} = ${fmt(total)}` : "—"}</strong>
          {total > 0n && !ownTotal && <span className="sub" data-testid="order-total-local"><LocalPrice shannons={total} asset={asset} suffix=" today" /></span>}
          {youGet > 0n && <span className="sub">{fmt(youGet)} after the {settings.platformFeeBasisPoints / 100}% fee · closes {closes}</span>}
        </div>
        <div className="note-row" style={{ background: "var(--fuji-light)", alignItems: "flex-start" }}>
          <Svg svg={NEW[2]} />
          <p>Joiners&apos; money is held, not sent. When it fills, you confirm with one tap and everyone is charged together. If it doesn&apos;t, everyone&apos;s money is released back to them; each pocket takes it in the next time its owner opens Tsunagu.</p>
        </div>
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {error && <div className="alert" role="alert">{error}</div>}
        <button type="button" className="btn" disabled={Boolean(step)} onClick={handlePublish}>Publish group order<Svg svg={NEW[3]} /></button>
      </main>
    </div>
  );
}
