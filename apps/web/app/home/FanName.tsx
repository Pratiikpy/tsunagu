"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { friendlyError } from "@/lib/person-error";

const NAME_MAX = 40;

/** The name creators see beside a fan's treats and notes, changed in place (ADR-170). */
export function FanName({ initial }: { initial: string }) {
  const router = useRouter();
  const [name, setName] = useState(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();
  const changed = trimmed !== initial.trim();

  async function save() {
    setState("saving"); setError(null);
    try {
      const r = await fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ displayName: trimmed }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Your name couldn't be saved. Please try again.");
      setState("saved");
      router.refresh();
    } catch (e) {
      setState("idle");
      setError(friendlyError(e, "Your name couldn't be saved. Please try again."));
    }
  }

  return (
    <section className="card" aria-labelledby="fan-name-title" data-testid="fan-name">
      <label id="fan-name-title" htmlFor="fan-name-input" className="label">Your name</label>
      <div className="fan-name-row">
        <input id="fan-name-input" value={name} maxLength={NAME_MAX} onChange={(e) => { setName(e.target.value); setState("idle"); }} autoComplete="nickname" />
        <button type="button" className="btn small" onClick={save} disabled={!changed || trimmed.length === 0 || state === "saving"}>
          {state === "saving" ? "Saving…" : state === "saved" && !changed ? "Saved" : "Save"}
        </button>
      </div>
      <p className="sub" style={{ margin: 0 }}>What creators see beside your treats and notes. Each treat can also go out anonymously.</p>
      {error && <p className="alert" role="alert" style={{ margin: 0 }}>{error}</p>}
    </section>
  );
}
