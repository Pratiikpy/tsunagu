"use client";

import { useRouter } from "next/navigation";
import { editorHref } from "@/lib/editor-href";
import { useState } from "react";
import { Svg } from "../../_ui/Svg";
import { send } from "@/lib/send";

/** Creates a draft shop item and opens its editor. */
export function AddShop({ icon, plus }: { icon: string; plus: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function handleAdd() {
    setBusy(true); setError(null);
    const r = await send<{ id?: string }>("/api/blocks", { json: { type: "shop_item" }, fallback: "That block wasn't added. Try again." });
    if (!r.ok || !r.data.id) { setBusy(false); setError(r.ok ? "That block wasn't added. Try again." : r.error); return; }
    router.push(editorHref(r.data.id));
  }
  return (
    <>
      <button type="button" className="kind-row press" onClick={handleAdd} disabled={busy}>
        <span className="tile" style={{ background: "var(--yuzu-light)" }}><Svg svg={icon} /></span>
        <span className="grow"><strong>Shop item</strong><span className="sub">Something you make, with stock and delivery. Comes with a pay link and QR code.</span></span>
        <Svg svg={plus} />
      </button>
      {error && <div className="alert" role="alert">{error}</div>}
    </>
  );
}
