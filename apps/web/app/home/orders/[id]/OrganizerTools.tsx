"use client";

import { assetOf, formatAmount, SHIP_NOTE_MAX_LENGTH, type JoinSetup } from "@tsunagu/core";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { JoinerRow } from "@/lib/join-details";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { friendlyError, PersonError } from "@/lib/person-error";
import { send } from "@/lib/send";
import { LocalTime } from "../../../_ui/LocalTime";

type Props = {
  campaignId: string; status: string; open: boolean; joiners: JoinerRow[]; ask: JoinSetup;
  settings: PocketSettings; rpId: string;
};

const STATE: Record<string, string> = { joining: "On its way", held: "Held", paid: "Charged", refunded: "Money back", failed: "Didn't go through" };

/**
 * The organizer's own tools on one group order (ADR-192): each joiner's quantity, choice and
 * answer; letting one person go while it fills; marking each charged joiner sent; and the whole
 * list as a spreadsheet.
 */
export function OrganizerTools({ campaignId, status, open, joiners, ask, settings, rpId }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const filled = status === "complete" || status === "partial" || status === "settling";
  const live = joiners.filter((j) => j.status !== "failed" && !(j.status === "refunded" && !j.releasedAt && !filled));
  const units = live.filter((j) => j.status === "held" || j.status === "paid").reduce((s, j) => s + j.quantity, 0);
  const byOption = ask.options.map((o) => ({ o, n: live.filter((j) => j.option === o && (j.status === "held" || j.status === "paid")).reduce((s, j) => s + j.quantity, 0) }));

  async function release(j: JoinerRow) {
    setBusy(j.participantId); setError(null);
    try {
      const r = await send(`/api/campaigns/${campaignId}/joiners/${j.participantId}`, { method: "PATCH", json: { action: "release" } });
      if (!r.ok) throw new PersonError(r.error);
      const hash = (r.data as { paymentHash?: string }).paymentHash;
      if (!hash) throw new PersonError("That hold can't be found. Reload and try again.");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket) throw new PersonError("Open your pocket on this device first: it is what gives the money back.");
      // Her pocket cancels the hold; the money is the joiner's again at once.
      await pocket.cancelHold(hash);
      await fetch(`/api/campaigns/${campaignId}`).catch(() => undefined);
      router.refresh();
    } catch (e) {
      setError(friendlyError(e, "That didn't go through. They are still in; try again."));
    } finally { setBusy(null); }
  }

  async function ship(j: JoinerRow) {
    setBusy(j.participantId); setError(null);
    const r = await send(`/api/campaigns/${campaignId}/joiners/${j.participantId}`, { method: "PATCH", json: { action: "ship", note: (notes[j.participantId] ?? "").trim() } });
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    router.refresh();
  }

  return (
    <section className="card organizer-tools" aria-labelledby="org-title" data-testid="organizer-tools" style={{ gap: 10 }}>
      <div className="kv" style={{ flexWrap: "wrap", gap: 8 }}>
        <strong id="org-title">Joiners&apos; details</strong>
        {joiners.length > 0 && <a className="btn second small" href={`/api/campaigns/${campaignId}/joiners`} download data-testid="joiners-csv">Download as a sheet</a>}
      </div>
      <span className="sub">{units} place{units === 1 ? "" : "s"} taken{byOption.length ? ` · ${byOption.map((b) => `${b.o}: ${b.n}`).join(" · ")}` : ""}</span>
      {live.length === 0 && <p className="sub" style={{ margin: 0 }}>No one yet. What each joiner tells you shows here.</p>}
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
        {live.map((j) => (
          <li key={j.participantId} className="builder-row" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 8 }} data-testid="organizer-joiner" data-status={j.status}>
            <span className="grow" style={{ display: "grid", gap: 2, minWidth: 0 }}>
              <strong>{j.name}{j.quantity > 1 ? ` × ${j.quantity}` : ""}{j.option ? ` · ${j.option}` : ""}</strong>
              {j.contact && <span className="sub" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{j.contact}</span>}
              <span className="sub">{j.releasedAt ? "You let them go" : STATE[j.status] ?? j.status}{j.amount && j.assetId ? ` · ${formatAmount(BigInt(j.amount), assetOf(j.assetId))}` : ""}
                {j.shippedAt && <> · sent <LocalTime iso={j.shippedAt} style="date" /></>}{j.receivedAt && <> · they confirmed it arrived</>}</span>
            </span>
            {open && j.status === "held" && !j.releasedAt && (
              <button type="button" className="btn second small" disabled={busy !== null} onClick={() => release(j)} data-testid="release-joiner">Let them go</button>
            )}
            {j.status === "paid" && !j.shippedAt && (
              <span style={{ display: "grid", gap: 6, width: "100%" }}>
                <input placeholder="Tracking number or where to collect (optional)" maxLength={SHIP_NOTE_MAX_LENGTH} value={notes[j.participantId] ?? ""}
                  onChange={(e) => setNotes({ ...notes, [j.participantId]: e.target.value })} aria-label={`Note for ${j.name}`} />
                <button type="button" className="btn small" disabled={busy !== null} onClick={() => ship(j)} data-testid="ship-joiner">Mark sent</button>
              </span>
            )}
          </li>
        ))}
      </ol>
      {open && <p className="hint" style={{ margin: 0 }}>Letting someone go gives their held money back from your pocket now, and frees their place. Use it if they asked, or you can&apos;t serve them.</p>}
      {error && <div className="alert" role="alert">{error}</div>}
    </section>
  );
}
