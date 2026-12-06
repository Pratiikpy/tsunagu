"use client";

import type { NotifyGroup } from "@tsunagu/core";
import { useState } from "react";

const ROWS: Array<{ group: NotifyGroup; title: string; sub: string }> = [
  { group: "waiting", title: "Money waiting for you", sub: "The moment it arrives" },
  { group: "filled", title: "Group order filled", sub: "Open Tsunagu so your pocket collects it" },
  { group: "deadlines", title: "Deadlines", sub: "A day before an order or goal closes" },
  { group: "requests", title: "New paid questions and requests", sub: "So you can answer in time" },
  { group: "supporters", title: "New supporters", sub: "One summary a day" },
  { group: "yours", title: "Things you paid for", sub: "Answers delivered and renewals to approve" },
];

/** Which kinds of notifications to send, and quiet hours in this browser's time zone (PATCH /api/me). */
export function NotifyPrefsForm({ off: initialOff, quietHours: initialQuiet }: { off: NotifyGroup[]; quietHours: boolean }) {
  const [off, setOff] = useState<NotifyGroup[]>(initialOff);
  const [quiet, setQuiet] = useState(initialQuiet);
  const [status, setStatus] = useState<string | null>(null);

  async function save(nextOff: NotifyGroup[], nextQuiet: boolean) {
    setOff(nextOff); setQuiet(nextQuiet); setStatus("Saving…");
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const r = await fetch("/api/me", {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ notifyPrefs: { off: nextOff, quietHours: nextQuiet, timeZone } }),
    }).catch(() => null);
    setStatus(r?.ok ? "Saved" : "That didn't save. Check your connection and try again.");
  }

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
                onChange={() => void save(on ? [...off, r.group] : off.filter((g) => g !== r.group), quiet)} />
              <span className="track" aria-hidden="true" />
            </span>
          </div>
        );
      })}
      <div className="toggle-row" style={{ borderTop: "2px dashed #CBC3EC" }}>
        <label htmlFor="notify-quiet" className="text"><strong>Quiet hours</strong><span>11 pm to 7 am. Money waiting still comes through</span></label>
        <span className="switch">
          <input id="notify-quiet" type="checkbox" role="switch" checked={quiet} onChange={() => void save(off, !quiet)} />
          <span className="track" aria-hidden="true" />
        </span>
      </div>
      <p className="sub" role="status" aria-live="polite" data-testid="notify-prefs-status" style={{ margin: status ? "4px 4px 8px" : 0 }}>{status}</p>
    </section>
  );
}
