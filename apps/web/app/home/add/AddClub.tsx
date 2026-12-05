"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Svg } from "../../_ui/Svg";

/** Creates a draft membership and opens its editor. */
export function AddClub({ icon, plus }: { icon: string; plus: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function handleAdd() {
    setBusy(true); setError(null);
    const r = await fetch("/api/blocks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "membership" }) }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!r?.ok || !j.id) { setBusy(false); setError(j.error ?? "That didn't work. Check your connection and try again."); return; }
    router.push(`/home/blocks/${j.id}`);
  }
  return (
    <>
      <button type="button" className="kind-row press" onClick={handleAdd} disabled={busy}>
        <span className="tile" style={{ background: "var(--fuji-light)" }}><Svg svg={icon} /></span>
        <span className="grow"><strong>Membership</strong><span className="sub">A monthly club. Members approve each month; nothing is charged automatically.</span></span>
        <Svg svg={plus} />
      </button>
      {error && <div className="alert" role="alert">{error}</div>}
    </>
  );
}
