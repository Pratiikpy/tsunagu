import { desc, eq } from "drizzle-orm";
import { askConfigToJson, defaultAskConfig, defaultTipConfig, tipConfigToJson } from "@tsunagu/core";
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
  if (body?.type !== "tip" && body?.type !== "ask") return jsonError(400, "This kind of block is not available yet");
  // Reply-or-refund holds each question's money with the creator's pledge key (ADR-5).
  if (body.type === "ask" && (typeof body.creatorPledgeKey !== "string" || !/^0[23][0-9a-f]{64}$/.test(body.creatorPledgeKey))) {
    return jsonError(400, "Open your pocket on this device to set this up");
  }
  const existing = await listBlocks(user.id, { liveOnly: false });
  if (existing.length >= MAX_BLOCKS) return jsonError(400, `A page holds up to ${MAX_BLOCKS} blocks`);
  const [last] = await db.select({ position: blocks.position }).from(blocks).where(eq(blocks.userId, user.id)).orderBy(desc(blocks.position)).limit(1);
  const name = user.displayName || user.handle || "me";
  const isAsk = body.type === "ask";
  const [created] = await db.insert(blocks).values({
    userId: user.id, type: isAsk ? "ask" : "tip", position: (last?.position ?? -1) + 1, status: "draft",
    title: (isAsk ? `Ask ${name} anything` : `Send ${name} a treat`).slice(0, 60),
    config: isAsk ? askConfigToJson(defaultAskConfig(body.creatorPledgeKey as string)) : tipConfigToJson(defaultTipConfig()),
  }).returning({ id: blocks.id });
  return Response.json({ id: created?.id }, { status: 201 });
}
