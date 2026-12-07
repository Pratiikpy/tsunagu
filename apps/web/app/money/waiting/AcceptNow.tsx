"use client";

import Link from "next/link";
import type { PocketSettings } from "@/lib/pocket-client";
import { ICONS as EXPIRING } from "../../_boards/C_Expiring";
import { Svg } from "../../_ui/Svg";
import { useAcceptWaiting } from "./useAcceptWaiting";

const KEY = EXPIRING[3];

/** "Accept X now" in the going-back-soon alert (C_Expiring): the same one-touch accept as C_Accept. */
export function AcceptNow({ ids, label, settings, rpId }: { ids: string[]; label: string; settings: PocketSettings; rpId: string }) {
  const { phase, outcomes, error, accept } = useAcceptWaiting(ids, settings, rpId);
  const landed = ids.filter((id) => outcomes[id] === "landed").length;
  return (
    <>
      <button type="button" className="expiring-accept press" disabled={phase === "opening" || phase === "accepting" || phase === "done"} onClick={() => { void accept(); }} data-testid="accept-now">
        <Svg svg={KEY} />{phase === "done" ? "Accepted" : label}
      </button>
      {(phase === "opening" || phase === "accepting") && <p className="expiring-status" role="status" aria-live="polite">{phase === "opening" ? "Opening your pocket…" : `Accepting… ${landed} of ${ids.length} landed. Keep this screen open.`}</p>}
      {phase === "done" && <p className="expiring-status" role="status">{landed === ids.length ? "All landed in your pocket." : `${landed} of ${ids.length} landed; the rest had already gone back.`}</p>}
      {phase === "slow" && <p className="expiring-status" role="status">Still on their way. <Link href="/money/waiting">Keep accepting</Link></p>}
      {error && <p className="expiring-status" role="alert">{error} <Link href="/pocket">Open my pocket</Link></p>}
    </>
  );
}
