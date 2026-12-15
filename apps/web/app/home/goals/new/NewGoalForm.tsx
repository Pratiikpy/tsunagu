"use client";

import { SceneImg, tileVar } from "../../../_ui/SceneArt";
import { amountInputProblem, ASSET_INFO, formatAmount, MAX_HOLD_DAYS, validateGoalDraft, type AssetId } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { startGoal } from "@/lib/group-order-client";
import { usePriceUnit } from "../../../_ui/PriceUnit";
import { getPocket, heldToken, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { ICONS as NEW } from "../../../_boards/V3NewOrder";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { Svg } from "../../../_ui/Svg";
import { friendlyError, PersonError } from "@/lib/person-error";
import { LocalPrice } from "../../../_ui/LocalPrice";

const DAYS = [3, 7, 10, 12];
const DAY_MS = 86_400_000;

/** Start a funding goal (design board C_EditGoal). */
export function NewGoalForm({ settings, rpId }: { settings: PocketSettings; rpId: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [target, setTarget] = useState("");
  const [minShare, setMinShare] = useState("5");
  const [days, setDays] = useState(7);
  const [asset, setAsset] = useState<AssetId>("ckb");
  const sym = ASSET_INFO[asset].symbol;
  // Her own money is allowed; the goal's amounts are fixed in its asset when it is published (ADR-223).
  const pu = usePriceUnit(null, { noun: "Amounts", ckbExample: "250", payer: "Supporters", fixedAtPublish: true }, asset);
  const ckb = (t: string): bigint | null => pu.parse(t);
  const fmt = (v: bigint) => formatAmount(v, asset);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const targetAmount = ckb(target) ?? 0n;
  const min = ckb(minShare) ?? 0n;
  const deadlineMs = Date.now() + days * DAY_MS;
  // What was typed is checked as typed first, so a refusal names what is wrong with it (QA area D, L-1).
  const typed = pu.unit === "ckb" ? amountInputProblem(target) ?? amountInputProblem(minShare)
    : ckb(target) === null || ckb(minShare) === null ? pu.problem : null;
  const check = typed ? { ok: false as const, reason: typed } : validateGoalDraft({ title, description, target: targetAmount, minShare: min, deadlineMs }, Date.now(), sym);

  async function handlePublish() {
    if (!check.ok) { setError(check.reason); return; }
    setError(null);
    try {
      setStep("Unlocking your pocket…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new PersonError("Set up your pocket first: that is where the goal's money is held.");
      setStep("Publishing…");
      if (asset !== "ckb" && !heldToken(pocket, "rusd")) throw new PersonError("Add RUSD to your pocket first: that is where the goal's RUSD is held.");
      const { id } = await startGoal(pocket, { title: title.trim(), description: description.trim(), targetAmount, minShare: min, deadlineMs, asset, local: pu.local({ targetAmount: target, minShare }) });
      router.push(`/home/orders/${id}/share`);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  return (
    <div className="phone">
      <header className="edit-scene" style={{ backgroundColor: "var(--sakura-light)", ...tileVar("/art/boardceditgoal-1.svg") }}>
        <SceneImg art="/art/boardceditgoal-1.svg" />
        <Link href="/home/add" aria-label="Back" className="round-btn press top-left"><Svg svg={NEW[0]} /></Link>
        <div className="edit-title"><h1 className="display">Funding goal</h1><span lang="ja">もくひょう</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        <label className="form-field"><span>What it&apos;s for</span>
          <input value={title} maxLength={60} placeholder="A new sticker printer" onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="form-field"><span>A few words for supporters (optional)</span>
          <textarea rows={2} maxLength={280} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        {settings.rusd && <AssetChoice asset={asset} onChange={setAsset} legend="Supporters pay in" />}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label className="form-field"><span>Target ({pu.label})</span><input inputMode="decimal" value={target} placeholder="250" onChange={(e) => setTarget(e.target.value)} />
            {ckb(target) !== null && (ckb(target) as bigint) > 0n && <span className="sub" data-testid="goal-target-local"><LocalPrice shannons={ckb(target) as bigint} asset={asset} suffix=" today" /></span>}</label>
          <label className="form-field"><span>Smallest share ({pu.label})</span><input inputMode="decimal" value={minShare} onChange={(e) => setMinShare(e.target.value)} /></label>
        </div>
        {pu.today(target) && <p className="hint" style={{ margin: 0 }} data-testid="goal-today">{pu.today(target)}</p>}
        {pu.select}
        <fieldset className="form-field">
          <legend>Ends in</legend>
          <div className="amount-grid" role="group" aria-label="Ends in">
            {DAYS.map((d) => <button key={d} type="button" className="amount press" aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>)}
          </div>
          <span className="sub" style={{ paddingLeft: 4 }}>{MAX_HOLD_DAYS} days at most: that&apos;s how long money can stay safely held.</span>
        </fieldset>
        <div className="card" style={{ gap: 6 }}>
          <strong>If the goal is…</strong>
          <span className="sub"><b>Reached:</b> you confirm with one tap and every supporter is charged together.</span>
          <span className="sub"><b>Not reached:</b> everyone&apos;s money is released back to them; each pocket takes it in the next time its owner opens Tsunagu. You pay nothing.</span>
          {targetAmount > 0n && <span className="sub">Fans see: 0 of {fmt(targetAmount)} · money back if it isn&apos;t reached</span>}
        </div>
        {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
        {error && <div className="alert" role="alert">{error}</div>}
        <button type="button" className="btn" disabled={Boolean(step)} onClick={handlePublish}>Publish goal<Svg svg={NEW[3]} /></button>
      </main>
    </div>
  );
}
