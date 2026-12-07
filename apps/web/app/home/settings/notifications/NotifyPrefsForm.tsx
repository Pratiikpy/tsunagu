"use client";

import type { NotifyGroup } from "@tsunagu/core";
import { useEffect, useState } from "react";
import { browserTimeZone } from "@/lib/browser-time-zone";

const ROWS: Array<{ group: NotifyGroup; title: string; sub: string }> = [
  { group: "waiting", title: "Money waiting for you", sub: "The moment it arrives, and again before it goes back" },
  { group: "sales", title: "Sales and treats", sub: "When money lands: treats, orders, unlocks, clubs, paid bills and shares" },
  { group: "filled", title: "Group order filled", sub: "Open Tsunagu so your pocket collects it" },
  { group: "deadlines", title: "Deadlines", sub: "A day before an order, goal or request closes" },
  { group: "requests", title: "New paid questions and requests", sub: "So you can answer in time" },
  { group: "supporters", title: "New supporters", sub: "One summary a day" },
  { group: "yours", title: "Things you paid for", sub: "Answers delivered and renewals to approve" },
];

/**
 * Which kinds of notifications to send, and quiet hours in the person's saved time zone (PATCH
 * /api/me). The zone is saved at sign-up and sign-in; a person who never had one saved gets this
 * browser's the first time they open this page, and one on another device's zone can switch here.
 */
export function NotifyPrefsForm({ off: initialOff, quietHours: initialQuiet, timeZone: savedZone }: { off: NotifyGroup[]; quietHours: boolean; timeZone: string | null }) {
  const [off, setOff] = useState<NotifyGroup[]>(initialOff);
  const [quiet, setQuiet] = useState(initialQuiet);
  const [zone, setZone] = useState<string | null>(savedZone);
  const [here, setHere] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  // Read in the browser only: the server renders without knowing where the person is.
  useEffect(() => {
    const tz = browserTimeZone();
    setHere(tz);
    if (savedZone) return;
    void fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ timeZone: tz }) })
      .then((r) => { if (r.ok) setZone(tz); }).catch(() => undefined);
  }, [savedZone]);

  async function save(nextOff: NotifyGroup[], nextQuiet: boolean, nextZone: string) {
    setOff(nextOff); setQuiet(nextQuiet); setStatus("Saving…");
    const r = await fetch("/api/me", {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ notifyPrefs: { off: nextOff, quietHours: nextQuiet, timeZone: nextZone } }),
    }).catch(() => null);
    if (r?.ok) setZone(nextZone);
    setStatus(r?.ok ? "Saved" : "That didn't save. Check your connection and try again.");
  }

  const current = zone ?? here ?? "UTC";
  return (
    <section className="settings-list" aria-labelledby="kinds-title" style={{ padding: "6px 12px" }}>
      <h2 id="kinds-title" className="label" style={{ margin: "8px 4px 2px" }}>Tell me about</h2>
      {ROWS.map((r) => {
        const on = !off.includes(r.group);
        const id = `notify-${r.group}`;
        return (
          <div key={r.group} className="toggle-row" style={{ borderTop: "2px dashed #CBC3EC" }}>
            <label htmlFor={id} className="text"><strong>{r.title}</strong><span>{r.sub}</span></label>
            <span className="switch">
              <input id={id} type="checkbox" role="switch" checked={on}
                onChange={() => void save(on ? [...off, r.group] : off.filter((g) => g !== r.group), quiet, current)} />
              <span className="track" aria-hidden="true" />
            </span>
          </div>
        );
      })}
      <div className="toggle-row" style={{ borderTop: "2px dashed #CBC3EC" }}>
        <label htmlFor="notify-quiet" className="text">
          <strong>Quiet hours</strong>
          <span data-testid="notify-time-zone">11 pm to 7 am{zone ? ` in ${zone.replace(/_/g, " ")}` : ""}. Money waiting still comes through</span>
        </label>
        <span className="switch">
          <input id="notify-quiet" type="checkbox" role="switch" checked={quiet} onChange={() => void save(off, !quiet, current)} />
          <span className="track" aria-hidden="true" />
        </span>
      </div>
      {zone && here && zone !== here && (
        <button type="button" className="btn second plain" style={{ margin: "4px 4px 8px" }} onClick={() => void save(off, quiet, here)}>
          Use this device&apos;s time zone ({here.replace(/_/g, " ")})
        </button>
      )}
      <p className="sub" role="status" aria-live="polite" data-testid="notify-prefs-status" style={{ margin: status ? "4px 4px 8px" : 0 }}>{status}</p>
    </section>
  );
}
