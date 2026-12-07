import { desc, eq } from "drizzle-orm";
import { apiAccessConfigToJson, defaultApiAccessConfig, defaultBlockTitle, defaultMeteredConfig, meteredConfigToJson, defaultMembershipConfig, membershipConfigToJson, askConfigToJson, defaultAskConfig, defaultShopConfig, defaultTipConfig, defaultUnlockConfig, shopConfigToJson, tipConfigToJson, unlockConfigToJson } from "@tsunagu/core";
import { blocks } from "@tsunagu/db";
import { listBlocks } from "@/lib/blocks";
import { db, jsonError, requireUser } from "@/lib/server";

const MAX_BLOCKS = 30;

/** The signed-in creator's blocks, in page order. */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  const list = await listBlocks(user.id, { liveOnly: false });
  return Response.json({ blocks: list.map((b) => ({ ...b, config: { ...b.config, amounts: b.config.amounts.map(String) } })) });
}

/** Add a block. Only the tip jar exists so far; it starts as a draft with sensible amounts. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { type?: unknown; creatorPledgeKey?: unknown } | null;
  if (body?.type !== "tip" && body?.type !== "ask" && body?.type !== "unlock" && body?.type !== "shop_item" && body?.type !== "membership" && body?.type !== "metered" && body?.type !== "api_access") return jsonError(400, "This kind of block is not available yet");
  // Reply-or-refund holds each question's money with the creator's pledge key (ADR-5).
  if (body.type === "ask" && (typeof body.creatorPledgeKey !== "string" || !/^0[23][0-9a-f]{64}$/.test(body.creatorPledgeKey))) {
    return jsonError(400, "Open your pocket on this device to set this up");
  }
  const existing = await listBlocks(user.id, { liveOnly: false });
  if (existing.length >= MAX_BLOCKS) return jsonError(400, `A page holds up to ${MAX_BLOCKS} blocks`);
  const [last] = await db.select({ position: blocks.position }).from(blocks).where(eq(blocks.userId, user.id)).orderBy(desc(blocks.position)).limit(1);
  const name = user.displayName || user.handle || "me";
  const type = body.type;
  const draft = type === "ask"
    ? { title: defaultBlockTitle("ask", name), config: askConfigToJson(defaultAskConfig(body.creatorPledgeKey as string)) }
    : type === "unlock" ? { title: "Something special", config: unlockConfigToJson(defaultUnlockConfig()) }
    : type === "shop_item" ? { title: "New item", config: shopConfigToJson(defaultShopConfig()) }
    : type === "api_access" ? { title: "Access for apps", config: apiAccessConfigToJson(defaultApiAccessConfig()) }
    : type === "metered" ? { title: "A story in chapters", config: meteredConfigToJson(defaultMeteredConfig()) }
    : type === "membership" ? { title: defaultBlockTitle("membership", name), config: membershipConfigToJson(defaultMembershipConfig()) }
    : { title: defaultBlockTitle("tip", name), config: tipConfigToJson(defaultTipConfig()) };
  const [created] = await db.insert(blocks).values({
    userId: user.id, type, position: (last?.position ?? -1) + 1, status: "draft", title: draft.title.slice(0, 60), config: draft.config,
  }).returning({ id: blocks.id });
  return Response.json({ id: created?.id }, { status: 201 });
}
