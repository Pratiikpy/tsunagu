"use client";

import { assetOf, formatAmount } from "@tsunagu/core";
import { useEffect, useRef, useState } from "react";

type Note = { id: string; from: string; body: string; paid: string; asset?: string };

const POLL_MS = 4000;
const SHOW_MS = 8000;
const SAMPLE: Note = { id: "sample", from: "A supporter", body: "This is how a treat will look on your stream.", paid: "500000000" };

/** Polls for new public treats and shows each, one at a time, for a few seconds. */
export function Overlay({ handle, name, test }: { handle: string; name: string; test: boolean }) {
  const [current, setCurrent] = useState<Note | null>(test ? SAMPLE : null);
  const queue = useRef<Note[]>([]);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    let after: string | null = null;
    let stopped = false;
    const poll = async () => {
      const r = await fetch(`/api/overlay/${handle}${after ? `?after=${encodeURIComponent(after)}` : ""}`).catch(() => null);
      const j = (await r?.json().catch(() => null)) as { now?: string; notes?: Note[] } | null;
      if (!j?.now) return;
      for (const n of j.notes ?? []) if (!seen.current.has(n.id)) { seen.current.add(n.id); queue.current.push(n); }
      // Carry on from the newest note seen, or from the server's clock when nothing arrived.
      after = j.notes?.length ? (j.notes[j.notes.length - 1] as Note & { at: string }).at : after ?? j.now;
    };
    void poll();
    const t = setInterval(() => { if (!stopped) void poll(); }, POLL_MS);
    return () => { stopped = true; clearInterval(t); };
  }, [handle]);

  useEffect(() => {
    if (current) {
      const t = setTimeout(() => setCurrent(null), SHOW_MS);
      return () => clearTimeout(t);
    }
    const t = setInterval(() => {
      const next = queue.current.shift();
      if (next) setCurrent(next);
    }, 500);
    return () => clearInterval(t);
  }, [current]);

  return (
    <div className="overlay-root" aria-live="polite">
      {current && (
        <div className="overlay-card" key={current.id} data-testid="overlay-card">
          <span className="overlay-kicker display">Treat for {name}</span>
          <strong className="display overlay-amount">{formatAmount(BigInt(current.paid), assetOf(current.asset))}</strong>
          <span className="overlay-from">from {current.from}</span>
          {current.body && <p className="overlay-note">&ldquo;{current.body}&rdquo;</p>}
        </div>
      )}
    </div>
  );
}
