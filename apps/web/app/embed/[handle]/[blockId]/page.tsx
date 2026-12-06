import { formatAmount, formatCkb } from "@tsunagu/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { rp } from "@/lib/server";
import { shopBlock, unitsLeft, unitsTaken } from "@/lib/shop";
import { findCreator } from "../../../[handle]/data";

export const metadata: Metadata = { title: "Tsunagu", robots: { index: false } };

type Props = { params: Promise<{ handle: string; blockId: string }> };

/**
 * The embed card a creator puts on her own site. It shows the item and price and opens the real
 * page in a new tab to pay: passkeys and the pocket never run inside someone else's frame.
 */
export default async function EmbedCard({ params }: Props) {
  const { handle, blockId } = await params;
  const c = await findCreator(handle);
  const block = await shopBlock(blockId);
  if (!c || !block || block.userId !== c.id || block.status !== "live") notFound();
  const left = unitsLeft(block.config, await unitsTaken(block.id));
  return (
    <main className={`embed-card theme-${c.theme}`}>
      <span className="sub">tsunagu/{c.handle}</span>
      <strong className="display" style={{ fontSize: 18 }}>{block.title}</strong>
      <span className="sub">{formatAmount(block.config.price, block.asset)}{left !== null ? ` · ${left === 0 ? "sold out" : `${left} left`}` : ""}</span>
      <a className="btn" href={`${rp.origin}/${c.handle}/shop?b=${block.id}`} target="_blank" rel="noopener noreferrer">{left === 0 ? "See item" : "Buy on Tsunagu"}</a>
    </main>
  );
}
