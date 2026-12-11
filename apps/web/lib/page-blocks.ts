import "server-only";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { formatAmount, linkHost, shopFromPrice, shopPricesVary } from "@tsunagu/core";
import { blocks, campaigns, mediaAssets } from "@tsunagu/db";
import { listApiBlocks } from "./api-access";
import { listAskBlocks, listBlocks } from "./blocks";
import { campaignView } from "./campaigns";
import { listMembershipBlocks, memberCount } from "./memberships";
import { listMeteredBlocks } from "./metered";
import { listShopBlocks } from "./shop";
import { listUnlockBlocks } from "./unlocks";
import { listLinkBlocks } from "./links";
import { db } from "./server";
import { isPristineDraft } from "./block-draft";

/** Campaign states that are still on the page (a finished order or goal has left it). */
const RUNNING = ["open", "filled", "settling", "partial", "closing"] as const;

export type BuilderKind = "tip" | "shop_item" | "unlock" | "metered" | "membership" | "ask" | "api_access" | "group_order" | "goal" | "link";

export interface BuilderBlock {
  id: string;
  type: BuilderKind;
  title: string;
  status: "draft" | "live" | "hidden";
  /** "Tip jar", "Group order"… */
  kindLabel: string;
  /** "from 5 CKB", "23 of 30"… */
  detail: string;
  /** A running group order or goal (they can't be edited or hidden once people hold money in them). */
  campaign: { id: string; phase: "open" | "full" | "settling" | "returning" } | null;
  /** Apps-only blocks never show on the page. */
  appsOnly: boolean;
}

/**
 * The blocks a creator arranges in the builder, in page order: every block that isn't removed,
 * except group orders and goals that have finished. The reorder API checks against the same set.
 */
export async function pageBlockIds(userId: string): Promise<string[]> {
  const rows = await db.select({ id: blocks.id, type: blocks.type, campaign: campaigns.status, status: blocks.status, config: blocks.config,
    hasMedia: sql<boolean>`exists (select 1 from ${mediaAssets} where ${mediaAssets.blockId} = ${blocks.id})` }).from(blocks)
    .leftJoin(campaigns, and(eq(campaigns.blockId, blocks.id), inArray(blocks.type, ["group_order", "goal"])))
    .where(and(eq(blocks.userId, userId), ne(blocks.status, "archived")))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  return rows
    .filter((r) => !isPristineDraft(r))
    .filter((r) => (r.type !== "group_order" && r.type !== "goal") || (r.campaign !== null && (RUNNING as readonly string[]).includes(r.campaign)))
    .map((r) => r.id);
}

/** The builder's list, with what each block is and a line about it. */
export async function builderBlocks(userId: string): Promise<BuilderBlock[]> {
  const ids = await pageBlockIds(userId);
  if (ids.length === 0) return [];
  const opts = { liveOnly: false };
  const [tips, asks, unlocks, shop, clubs, stories, apis, links, camps] = await Promise.all([
    listBlocks(userId, opts), listAskBlocks(userId, opts), listUnlockBlocks(userId, opts), listShopBlocks(userId, opts),
    listMembershipBlocks(userId, opts), listMeteredBlocks(userId, opts), listApiBlocks(userId, opts), listLinkBlocks(userId, opts),
    db.select({ id: campaigns.id, blockId: campaigns.blockId }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
      .where(and(eq(blocks.userId, userId), inArray(campaigns.kind, ["group_order", "goal"]), inArray(campaigns.status, [...RUNNING]))),
  ]);
  const byId = new Map<string, BuilderBlock>();
  const add = (b: Omit<BuilderBlock, "campaign" | "appsOnly"> & Partial<Pick<BuilderBlock, "campaign" | "appsOnly">>) =>
    byId.set(b.id, { campaign: null, appsOnly: false, ...b });
  for (const b of tips) {
    const from = b.config.amounts[0];
    add({ id: b.id, type: "tip", title: b.title, status: b.status, kindLabel: "Tip jar", detail: from !== undefined ? `from ${formatAmount(from, b.asset)}` : "any amount" });
  }
  for (const b of asks) {
    const kindLabel = b.config.kind === "commission" ? "Commission" : b.config.kind === "booking" ? "Booking" : "Reply or refund";
    add({ id: b.id, type: "ask", title: b.title, status: b.status, kindLabel, detail: formatAmount(b.config.price, b.asset) });
  }
  for (const b of unlocks) add({ id: b.id, type: "unlock", title: b.title, status: b.status, kindLabel: "Unlock", detail: b.config.fileName ? formatAmount(b.config.price, b.asset) : "no file yet" });
  for (const b of shop) add({ id: b.id, type: "shop_item", title: b.title, status: b.status, kindLabel: "Shop item", detail: `${shopPricesVary(b.config) ? "from " : ""}${formatAmount(shopFromPrice(b.config), b.asset)}${b.config.variants.length > 0 ? ` · ${b.config.variants.length} choices` : ""}` });
  const members = await Promise.all(clubs.map((b) => memberCount(b.id)));
  clubs.forEach((b, i) => {
    const n = members[i] ?? 0;
    add({ id: b.id, type: "membership", title: b.title, status: b.status, kindLabel: "Membership", detail: `${formatAmount(b.config.price, b.asset)} a month · ${n} member${n === 1 ? "" : "s"}` });
  });
  for (const b of stories) add({ id: b.id, type: "metered", title: b.title, status: b.status, kindLabel: "Pay as you go", detail: `${formatAmount(b.config.pricePerChapter, b.asset)} a chapter` });
  for (const b of apis) add({ id: b.id, type: "api_access", title: b.title, status: b.status, kindLabel: "Access for apps", detail: `${formatAmount(b.config.pricePerRequest, b.asset)} a request`, appsOnly: true });
  for (const b of links) add({ id: b.id, type: "link", title: b.title, status: b.status, kindLabel: "Link", detail: b.config.url ? linkHost(b.config.url) : "no address yet" });
  const views = await Promise.all(camps.map((c) => campaignView(c.id)));
  for (const v of views) {
    if (!v || (v.kind !== "group_order" && v.kind !== "goal")) continue;
    const phase = v.status === "open" ? "open" : v.status === "filled" ? "full" : v.status === "closing" ? "returning" : "settling";
    const detail = v.kind === "goal" && v.targetAmount ? `${formatAmount(BigInt(v.heldAmount), v.assetId)} of ${formatAmount(BigInt(v.targetAmount), v.assetId)}` : `${v.joined} of ${v.target}`;
    add({ id: v.blockId, type: v.kind, title: v.title, status: "live", kindLabel: v.kind === "goal" ? "Goal" : "Group order", detail, campaign: { id: v.id, phase } });
  }
  return ids.flatMap((id) => byId.get(id) ?? []);
}
