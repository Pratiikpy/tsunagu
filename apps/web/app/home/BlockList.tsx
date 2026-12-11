"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { BuilderBlock } from "@/lib/page-blocks";
import { ICONS as B } from "../_boards/V3Builder";
import { BLOCK_ICON } from "../_ui/kindIcons";
import { Svg } from "../_ui/Svg";
import { send } from "@/lib/send";

/** One row of the phone builder: a block as the page orders it, with a line about it. */
export type BlockRow = Pick<BuilderBlock, "id" | "type" | "title" | "status" | "kindLabel" | "detail" | "campaign" | "appsOnly">;

const TILE: Record<BlockRow["type"], string> = {
  group_order: "var(--sakura-light)", goal: "var(--fuji-light)", tip: "var(--sakura-light)", unlock: "var(--fuji-light)", metered: "var(--matcha-light)",
  shop_item: "var(--yuzu-light)", membership: "var(--yuzu-light)", ask: "var(--matcha-light)", api_access: "var(--drop)", link: "var(--washi-deep)",
};

/** Each kind's row keeps the test id its own list had, so every flow finds its block the same way. */
const TEST_ID: Record<BlockRow["type"], string> = {
  tip: "home-tip-block", ask: "home-ask-block", unlock: "home-unlock-block", shop_item: "home-shop-block", membership: "home-club-block",
  metered: "home-story-block", api_access: "home-api-block", group_order: "home-order", goal: "home-order", link: "home-link-block",
};

const PHASE = { open: "Open", full: "Full", settling: "Charging", returning: "Returning" } as const;

function stampOf(b: BlockRow): { text: string; done: boolean } {
  if (b.campaign) return { text: PHASE[b.campaign.phase], done: b.campaign.phase === "open" || b.campaign.phase === "full" };
  if (b.appsOnly) return { text: b.status === "live" ? "On" : "Off", done: b.status === "live" };
  return { text: b.status === "live" ? "Live" : b.status === "hidden" ? "Hidden" : "Draft", done: b.status === "live" };
}

/**
 * Every block on the creator's page, in the page's own order, each with move up and down (V3Builder):
 * tip jars, shop items, unlocks, stories, clubs, requests, running group orders and goals, and the
 * apps-only access block. Moving one saves the whole page order, as the desktop builder does.
 */
export function BlockList({ blocks }: { blocks: BlockRow[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(blocks);
  // What the server last sent: a refresh after a refused move shows the page as it is now.
  const [stored, setStored] = useState(blocks);
  if (stored !== blocks) { setStored(blocks); setRows(blocks); }
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleMove(index: number, by: -1 | 1) {
    const next = [...rows];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(index + by, 0, moved);
    setRows(next);
    setSaving(true);
    const r = await send("/api/blocks/reorder", { json: { ids: next.map((x) => x.id), scope: "page" }, fallback: "The new order didn't save. Try again." });
    setSaving(false);
    if (!r.ok) {
      setRows(rows);
      if (r.status === 409) {
        // The page changed elsewhere (another tab or device): show it as it is now, so the next try can work.
        setError("Your blocks changed in another tab or on another device. This list now shows them as they are; move them again.");
        router.refresh();
      } else {
        setError(r.status === null ? "The new order didn't save: Tsunagu couldn't be reached. Check your connection and try again." : r.error);
      }
      return;
    }
    setError(null);
    router.refresh();
  }

  return (
    <section aria-labelledby="blocks-title" className="block-list">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h2 id="blocks-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Your blocks</h2>
        <span className="sub">{rows.length > 1 ? "Use the arrows to reorder" : "In the order your page shows them"}</span>
      </div>
      <ol>
        {rows.map((b, i) => {
          const stamp = stampOf(b);
          const href = b.campaign ? `/home/orders/${b.campaign.id}` : `/home/blocks/${b.id}`;
          return (
            <li key={b.id} className="builder-row" data-testid="builder-row" data-kind={b.type}>
              <span className="mover">
                <button type="button" aria-label={`Move ${b.title} up`} disabled={i === 0 || saving} onClick={() => handleMove(i, -1)}>▲</button>
                <button type="button" aria-label={`Move ${b.title} down`} disabled={i === rows.length - 1 || saving} onClick={() => handleMove(i, 1)}>▼</button>
              </span>
              {/* The name a screen reader hears is the row's own visible text, after a hidden "Edit"
                  (WCAG 2.5.3: a voice user says what they see). */}
              <Link href={href} className="builder-row-body press" data-testid={TEST_ID[b.type]}>
                <span className="tile" style={{ background: TILE[b.type] }}><Svg svg={BLOCK_ICON[b.type]} /></span>
                <span className="grow"><strong><span className="sr-only">Edit </span>{b.title}</strong><span className="sub">{b.kindLabel} · {b.detail}{b.appsOnly ? " · not on your page" : ""}</span></span>
                <span className={`stamp ${stamp.done ? "paid" : "held"}`}>{stamp.text}</span>
                <span className="edit-chevron" aria-hidden="true"><Svg svg={B[4]} /></span>
              </Link>
            </li>
          );
        })}
      </ol>
      {error && <div className="alert" role="alert">{error}</div>}
      <Link href="/home/add" className="add-block press"><Svg svg={B[17]} />Add a block</Link>
    </section>
  );
}
