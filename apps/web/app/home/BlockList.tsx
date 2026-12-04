"use client";

import { formatCkb } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ICONS as B } from "../_boards/V3Builder";
import { Svg } from "../_ui/Svg";

interface Row { id: string; title: string; status: "draft" | "live" | "hidden"; from: string | null }

const STAMP = { live: "Live", draft: "Draft", hidden: "Hidden" } as const;

/** The creator's blocks in page order, with move up and down (V3Builder). */
export function BlockList({ blocks }: { blocks: Row[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(blocks);
  const [error, setError] = useState<string | null>(null);

  async function handleMove(index: number, by: -1 | 1) {
    const next = [...rows];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(index + by, 0, moved);
    setRows(next);
    const r = await fetch("/api/blocks/reorder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: next.map((x) => x.id) }) }).catch(() => null);
    if (!r?.ok) { setRows(rows); setError("The new order didn't save. Try again."); return; }
    setError(null);
    router.refresh();
  }

  return (
    <section aria-labelledby="blocks-title" className="block-list">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h2 id="blocks-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Your blocks</h2>
        <span className="sub">Use the arrows to reorder</span>
      </div>
      <ol>
        {rows.map((b, i) => (
          <li key={b.id} className="builder-row" data-testid="builder-row">
            <span className="mover">
              <button type="button" aria-label={`Move ${b.title} up`} disabled={i === 0} onClick={() => handleMove(i, -1)}>▲</button>
              <button type="button" aria-label={`Move ${b.title} down`} disabled={i === rows.length - 1} onClick={() => handleMove(i, 1)}>▼</button>
            </span>
            <span className="tile" style={{ background: "var(--sakura-light)" }}><Svg svg={B[6]} /></span>
            <span className="grow"><strong>{b.title}</strong><span className="sub">Tip jar{b.from ? ` · from ${formatCkb(BigInt(b.from))} CKB` : ""}</span></span>
            <span className={`stamp ${b.status === "live" ? "paid" : "held"}`}>{STAMP[b.status]}</span>
            <Link href={`/home/blocks/${b.id}`} aria-label={`Edit ${b.title}`} className="round-btn press" style={{ width: 40, height: 40 }}><Svg svg={B[4]} /></Link>
          </li>
        ))}
      </ol>
      {error && <div className="alert" role="alert">{error}</div>}
      <Link href="/home/add" className="add-block press"><Svg svg={B[17]} />Add a block</Link>
    </section>
  );
}
