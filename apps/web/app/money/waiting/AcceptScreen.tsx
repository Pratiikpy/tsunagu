"use client";

import { formatAmount, formatTotals, sumByAsset } from "@tsunagu/core";
import Link from "next/link";
import { useState } from "react";
import type { PocketSettings } from "@/lib/pocket-client";
import type { WaitingPayment } from "@/lib/waiting";
import { purposeLabel } from "@/lib/purposes";
import { ICONS as ACCEPT } from "../../_boards/C_Accept";
import { RoundFace } from "../../_ui/SupporterFace";
import { Svg } from "../../_ui/Svg";
import { durationText, percentLeft } from "./time";
import { useAcceptWaiting } from "./useAcceptWaiting";

const CLOCK = ACCEPT[2];
const LOCK = ACCEPT[7];
const KEY = ACCEPT[8];

type Props = { items: WaitingPayment[]; serverNow: number; settings: PocketSettings; rpId: string };

/** "Sent a treat: "for batch 4!"" in the creator's own words for what it was. */
function whatItIs(p: WaitingPayment): string {
  const thing = purposeLabel(p.purpose).toLowerCase();
  const article = /^[aeiou]/.test(thing) ? "an" : "a";
  return `${p.hold ? "For your" : `Sent ${article}`} ${thing}${p.note ? `: “${p.note}”` : ""}`;
}

/**
 * Money waiting for the creator (design board C_Accept): each payment, how long before it goes
 * back, and one passkey touch that opens her pocket to accept them all.
 */
export function AcceptScreen({ items: current, serverNow, settings, rpId }: Props) {
  const feePercent = settings.platformFeeBasisPoints / 100;
  // What was on screen when she tapped accept stays listed with each outcome, though the page's own
  // list (re-read after they land) no longer includes them.
  const [accepted, setAccepted] = useState<WaitingPayment[] | null>(null);
  const items = accepted ?? current;
  const { phase, outcomes, error, accept } = useAcceptWaiting(items.map((i) => i.id), settings, rpId);
  const total = formatTotals(sumByAsset(items.map((i) => ({ assetId: i.assetId, amount: BigInt(i.amount) }))));
  const busy = phase === "opening" || phase === "accepting";
  const landed = items.filter((i) => outcomes[i.id] === "landed");

  if (items.length === 0 && phase === "idle") {
    return (
      <div className="card" data-testid="nothing-waiting" style={{ gap: 6 }}>
        <strong>Nothing is waiting for you</strong>
        <span className="sub">When someone pays while your app is closed, it waits here until you accept it. Keep notifications on to hear about it the moment it arrives.</span>
        <Link href="/money" className="btn second plain">Go to my money</Link>
      </div>
    );
  }

  return (
    <>
      <p className="accept-lead">This money is on its way to you. Each amount is what reaches you, after Tsunagu&apos;s {feePercent}% fee. It lands when you accept it with your key. Anything you don&apos;t accept in time goes back to the sender.{items.some((i) => i.hold) ? " Money for a group order, a goal or a question is only held when you accept it: it is yours once the order fills or you deliver." : ""}</p>
      <ul className="waiting-list" aria-label="Payments waiting for you">
        {items.map((p) => {
          const outcome = outcomes[p.id];
          const left = p.returnsAt ? Date.parse(p.returnsAt) - serverNow : null;
          return (
            <li key={p.id} className="waiting-item" data-testid="waiting-item" data-outcome={outcome ?? "waiting"}>
              <div className="waiting-top">
                <RoundFace name={p.from} />
                <span className="grow"><strong>{p.from}</strong><span className="sub">{whatItIs(p)}</span>{p.hold && <span className="sub" data-testid="waiting-hold">Held for it once accepted, not yet yours</span>}</span>
                <span className="display waiting-amount">{formatAmount(BigInt(p.amount), p.assetId)}</span>
                <span className={`waiting-seal display${outcome === "landed" ? " landed" : ""}`}>{outcome === "landed" ? "Landed" : outcome === "back" ? "Went back" : "Waiting"}</span>
              </div>
              {!outcome && (
                <div className="waiting-time">
                  <Svg svg={CLOCK} />
                  {p.returnsAt && left !== null ? (
                    <>
                      <span className="grow"><span className="time-bar" role="img" aria-label={`${durationText(Math.max(0, left))} left before it goes back`}>
                        <span style={{ width: `${percentLeft(p.since, p.returnsAt, serverNow)}%` }} /></span></span>
                      <span className="time-left">{left < 60_000 ? "goes back any moment" : `goes back in ${durationText(left)}`}</span>
                    </>
                  ) : <span className="time-left">{p.arriving ? (p.hold ? "being held for you now" : "arriving in your pocket now") : "goes back if it isn't accepted in time"}</span>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="note-row accept-note">
        <Svg svg={LOCK} />
        <p>Your key lives on this phone, so money can only land while you have the app open. Each payment waits until the time shown, then is released back to whoever paid.</p>
      </div>
      <div className="accept-actions">
        {phase === "accepting" && <p className="hint" role="status" aria-live="polite">Accepting… keep this screen open. {landed.length} of {items.length} landed.</p>}
        {phase === "opening" && <p className="hint" role="status" aria-live="polite">Opening your pocket…</p>}
        {phase === "done" && (
          <div className="info-row matcha" role="status" data-testid="accept-done">
            <p><strong>{landed.length === items.length ? `All ${items.length === 1 ? "of it" : items.length} landed in your pocket.` : `${landed.length} of ${items.length} landed.`}</strong> {landed.length < items.length ? "The rest had already gone back to their senders." : landed.some((i) => i.hold) ? "Money for an order, a goal or a question is now held for it; everything else reads Paid, with a receipt." : "Each sender's payment now reads Paid, with a receipt."}</p>
          </div>
        )}
        {phase === "slow" && <div className="alert" role="status">Some are still on their way. Keep this screen open, or open your pocket: it keeps accepting while it&apos;s open.</div>}
        {error && <div className="alert" role="alert">{error} <Link href="/pocket">Open my pocket</Link></div>}
        {phase === "done" ? (
          <Link href="/money" className="btn">Go to my money</Link>
        ) : (
          <>
            <p className="accept-hint">One touch of your key accepts {items.length === 1 ? "it" : items.length === 2 ? "both" : `all ${items.length}`}</p>
            <button type="button" className="btn accept-btn" disabled={busy} onClick={() => { setAccepted(current); void accept(); }} data-testid="accept-all"><Svg svg={KEY} />{items.length === 1 ? `Accept ${total}` : `Accept all ${total}`}</button>
          </>
        )}
        <Link href="/helper" className="see-all accept-helper">Get paid while your phone is off: set up a helper</Link>
      </div>
    </>
  );
}
