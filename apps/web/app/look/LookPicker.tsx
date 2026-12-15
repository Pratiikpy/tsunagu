"use client";

import type { Theme } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ICONS as LOOK } from "../_boards/V3Themes";
import { Svg } from "../_ui/Svg";

const LOOKS: Array<{ id: Theme; name: string; desc: string; art: string }> = [
  { id: "sticker", name: "Sticker", desc: "Crisp outlines, solid shadows and bright fills. Easy to spot in a busy group chat.", art: LOOK[2] },
  { id: "mochi", name: "Mochi", desc: "Softer pastels with no outlines. Calm and gentle, good for a cosy shop.", art: LOOK[3] },
  { id: "notebook", name: "Notebook", desc: "Lined paper, tape and doodles. Feels like a handmade zine.", art: LOOK[4] },
];

export function LookPicker({ current, onboarding, returnTo }: { current: Theme; onboarding: boolean; returnTo: string }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Theme>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = LOOKS.find((l) => l.id === picked) ?? LOOKS[0];

  async function handleUse() {
    setBusy(true); setError(null);
    const r = await fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ theme: picked }) }).catch(() => null);
    if (!r?.ok) {
      setBusy(false);
      setError("That didn't save. Check your connection and try again.");
      return;
    }
    router.push(returnTo);
  }

  return (
    <div className="phone">
      <header className="look-scene">
        <img src="/art/boardv3themes-1.svg" alt="" />
        <Link href={returnTo} aria-label={onboarding ? "Skip for now" : returnTo === "/home/settings" ? "Back to settings" : "Back"} className="round-btn press top-left"><Svg svg={LOOK[0]} /></Link>
        {onboarding && <div className="chip top-right" data-testid="look-step"><Svg svg={LOOK[1]} />Step 3 of 3</div>}
        <div className="look-title">
          <span lang="ja" className="pill wait">きせかえ</span>
          <h1 className="display">Pick a look<br />for your page</h1>
        </div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 16, paddingTop: 22 }}>
        <div role="radiogroup" aria-label="Page look" className="look-grid">
          {LOOKS.map((l) => (
            <button key={l.id} type="button" role="radio" aria-checked={picked === l.id} className="look-card press" onClick={() => setPicked(l.id)}>
              <Svg svg={l.art} />
              <span className="display" style={{ fontSize: 13.5 }}>{l.name}</span>
              {picked === l.id && <span className="look-tick" aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
        <div className="card" aria-live="polite">
          <strong className="display" style={{ fontSize: 16 }}>{info?.name}</strong>
          <p className="sub" style={{ margin: 0, fontSize: 13.5 }}>{info?.desc}</p>
        </div>
        <p className="hint" style={{ textAlign: "left", display: "flex", alignItems: "center", gap: 8 }}><Svg svg={LOOK[5] as string} />You can change it any time. Your blocks stay put.</p>
        {error && <div className="alert" role="alert">{error}</div>}
        <div style={{ flexGrow: 1 }} />
        <button type="button" className="btn" onClick={handleUse} disabled={busy}>{busy ? "Saving…" : `Use ${info?.name}`}<Svg svg={LOOK[6] as string} /></button>
      </main>
    </div>
  );
}
