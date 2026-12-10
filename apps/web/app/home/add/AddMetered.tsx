"use client";

import { useRouter } from "next/navigation";
import { editorHref } from "@/lib/editor-href";
import { useState } from "react";
import { Svg } from "../../_ui/Svg";
import { send } from "@/lib/send";

/** Creates a draft pay-as-you-go story and opens its editor. */
export function AddMetered({ icon, plus }: { icon: string; plus: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function handleAdd() {
    setBusy(true); setError(null);
    const r = await send<{ id?: string }>("/api/blocks", { json: { type: "metered" }, fallback: "That block wasn't added. Try again." });
    if (!r.ok || !r.data.id) { setBusy(false); setError(r.ok ? "That block wasn't added. Try again." : r.error); return; }
    router.push(editorHref(r.data.id));
  }
  return (
    <>
      <button type="button" className="kind-row press" onClick={handleAdd} disabled={busy}>
        <span className="tile" style={{ background: "var(--sakura-light)" }}><Svg svg={icon} /></span>
        <span className="grow"><strong>Pay as you go</strong><span className="sub">An audio or video story in chapters. Listeners pay a little per chapter and stop any time.</span></span>
        <Svg svg={plus} />
      </button>
      {error && <div className="alert" role="alert">{error}</div>}
    </>
  );
}
