import "server-only";
import { assetOf, type AssetId, type LocalPricing } from "@tsunagu/core";
import { localOf, todayPrices } from "./local-pricing";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { askConfigFromJson, tipConfigFromJson, type AskConfig, type TipConfig } from "@tsunagu/core";
import { blocks } from "@tsunagu/db";
import { db } from "./server";

export interface TipBlockView {
  id: string;
  type: "tip";
  title: string;
  status: "draft" | "live" | "hidden";
  position: number;
  config: TipConfig; local?: LocalPricing | null;
  /** What fans pay in: CKB, or RUSD when the creator chose it. */
  asset: AssetId;
}

/** A person's blocks in page order. `liveOnly` for the public page. Archived blocks never show. */
export async function listBlocks(userId: string, opts: { liveOnly: boolean }): Promise<TipBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived"), inArray(blocks.type, ["tip"])))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  const out: TipBlockView[] = [];
  for (const r of rows) {
    const config = tipConfigFromJson(r.config);
    if (!config || r.status === "archived") continue; // a block we cannot read is never shown
    out.push({ id: r.id, type: "tip", title: r.title, status: r.status, position: r.position, config, local: localOf(r.config), asset: assetOf(r.currency) });
  }
  return todayPrices(out);
}

/** One live tip block of a creator, for payment checks and the treat sheet. */
export async function liveTipBlock(userId: string, blockId: string): Promise<TipBlockView | null> {
  if (!/^[0-9a-f-]{36}$/.test(blockId)) return null;
  return (await listBlocks(userId, { liveOnly: true })).find((b) => b.id === blockId) ?? null;
}

export interface AskBlockView { id: string; type: "ask"; title: string; status: "draft" | "live" | "hidden"; config: AskConfig; local?: LocalPricing | null; asset: AssetId }

/** A creator's reply-or-refund blocks (questions), newest first. */
export async function listAskBlocks(userId: string, opts: { liveOnly: boolean }): Promise<AskBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.type, "ask"), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived")))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  const out: AskBlockView[] = [];
  for (const r of rows) {
    const config = askConfigFromJson(r.config);
    if (!config || r.status === "archived") continue;
    out.push({ id: r.id, type: "ask", title: r.title, status: r.status, config, local: localOf(r.config), asset: assetOf(r.currency) });
  }
  return todayPrices(out);
}
