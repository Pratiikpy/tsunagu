"use client";

import { useState } from "react";
import { send } from "@/lib/send";
import { LocalTime } from "../../../_ui/LocalTime";

type Blocked = { userId: string; name: string; handle: string | null; since: string };

/** People she blocked from sending requests (ADR-226), each with Unblock. Shown only when there are some. */
export function BlockedAskers({ initial }: { initial: Blocked[] }) {
  const [people, setPeople] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  if (people.length === 0) return null;
  async function unblock(p: Blocked) {
    setError(null);
    const r = await send(`/api/request-blocks/${p.userId}`, { method: "DELETE", fallback: "That didn't work. Try again." });
    if (!r.ok) { setError(r.error); return; }
    setPeople(people.filter((x) => x.userId !== p.userId));
  }
  return (
    <section className="card" aria-labelledby="blocked-askers-title" data-testid="blocked-askers" style={{ gap: 8 }}>
      <strong id="blocked-askers-title">Blocked from sending you requests</strong>
      <span className="sub">They see that you aren&apos;t taking requests from them. Everything else on your page stays open to them.</span>
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
        {people.map((p) => (
          <li key={p.userId} className="builder-row" data-testid="blocked-asker">
            <span className="grow" style={{ display: "grid", gap: 2 }}><strong>{p.name}</strong><span className="sub">Since <LocalTime iso={p.since} style="date" /></span></span>
            <button type="button" className="btn second small" onClick={() => void unblock(p)} data-testid="unblock-asker">Unblock</button>
          </li>
        ))}
      </ol>
      {error && <div className="alert" role="alert">{error}</div>}
    </section>
  );
}
