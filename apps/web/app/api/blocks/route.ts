import { and, desc, eq, sql } from "drizzle-orm";
import { apiAccessConfigToJson, defaultApiAccessConfig, defaultLinkConfig, linkConfigToJson, defaultBlockTitle, defaultMeteredConfig, meteredConfigToJson, defaultMembershipConfig, membershipConfigToJson, askConfigToJson, defaultAskConfig, defaultShopConfig, defaultUnlockConfig, shopConfigToJson, unlockConfigToJson } from "@tsunagu/core";
import { blocks, mediaAssets } from "@tsunagu/db";
import { defaultTipJar } from "@/lib/tip-defaults";
import { db, jsonError, requireUser } from "@/lib/server";
import { isPristineDraft, withUnsavedMark } from "@/lib/block-draft";
import { pageBlockIds } from "@/lib/page-blocks";

const MAX_BLOCKS = 30;

/** Add a block of one kind. It starts as an unsaved draft with sensible settings, opened in its editor. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { type?: unknown; creatorPledgeKey?: unknown } | null;
  if (body?.type !== "tip" && body?.type !== "ask" && body?.type !== "unlock" && body?.type !== "shop_item" && body?.type !== "membership" && body?.type !== "metered" && body?.type !== "api_access" && body?.type !== "link") return jsonError(400, "This kind of block is not available yet");
  // Reply-or-refund holds each question's money with the creator's pledge key (ADR-5).
  if (body.type === "ask" && (typeof body.creatorPledgeKey !== "string" || !/^0[23][0-9a-f]{64}$/.test(body.creatorPledgeKey))) {
    return jsonError(400, "Open your pocket on this device to set this up");
  }
  // Tapping a kind again reuses the block she opened and never saved, so looking leaves nothing behind.
  const unsaved = (await db.select({ id: blocks.id, status: blocks.status, config: blocks.config,
    hasMedia: sql<boolean>`exists (select 1 from ${mediaAssets} where ${mediaAssets.blockId} = ${blocks.id})` })
    .from(blocks).where(and(eq(blocks.userId, user.id), eq(blocks.type, body.type), eq(blocks.status, "draft")))).find(isPristineDraft);
  if (unsaved) {
    if (body.type === "ask") {
      // Her pledge key may have changed (a new device): the reused question block takes the current one, still unsaved.
      const name = user.displayName || user.handle || "me";
      await db.update(blocks).set({ config: withUnsavedMark(askConfigToJson(defaultAskConfig(body.creatorPledgeKey as string))), title: defaultBlockTitle("ask", name).slice(0, 60) }).where(eq(blocks.id, unsaved.id));
    }
    return Response.json({ id: unsaved.id }, { status: 200 });
  }
  // Every block on her page counts toward the limit, not only tip jars (finished orders have left the page).
  if ((await pageBlockIds(user.id)).length >= MAX_BLOCKS) return jsonError(400, `A page holds up to ${MAX_BLOCKS} blocks`);
  const [last] = await db.select({ position: blocks.position }).from(blocks).where(eq(blocks.userId, user.id)).orderBy(desc(blocks.position)).limit(1);
  const name = user.displayName || user.handle || "me";
  const type = body.type;
  const draft = type === "ask"
    ? { title: defaultBlockTitle("ask", name), config: askConfigToJson(defaultAskConfig(body.creatorPledgeKey as string)) }
    : type === "unlock" ? { title: "Something special", config: unlockConfigToJson(defaultUnlockConfig()) }
    : type === "shop_item" ? { title: "New item", config: shopConfigToJson(defaultShopConfig()) }
    : type === "api_access" ? { title: "Access for apps", config: apiAccessConfigToJson(defaultApiAccessConfig()) }
    : type === "metered" ? { title: "A story in chapters", config: meteredConfigToJson(defaultMeteredConfig()) }
    : type === "link" ? { title: "My link", config: linkConfigToJson(defaultLinkConfig()) }
    : type === "membership" ? { title: defaultBlockTitle("membership", name), config: membershipConfigToJson(defaultMembershipConfig()) }
    : { title: defaultBlockTitle("tip", name), config: await defaultTipJar() };
  const [created] = await db.insert(blocks).values({
    userId: user.id, type, position: (last?.position ?? -1) + 1, status: "draft", title: draft.title.slice(0, 60), config: withUnsavedMark(draft.config),
  }).returning({ id: blocks.id });
  return Response.json({ id: created?.id }, { status: 201 });
}
