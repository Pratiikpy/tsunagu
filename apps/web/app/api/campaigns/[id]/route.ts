import { VIEW_RECONCILE_MS } from "@tsunagu/payments";
import { eq } from "drizzle-orm";
import { GROUP_ORDER_DESCRIPTION_MAX } from "@tsunagu/core";
import { auditLog, blocks } from "@tsunagu/db";
import { ownedCampaign } from "@/lib/campaign-owner";
import { campaignView } from "@/lib/campaigns";
import { db, jsonError, payments, requireUser } from "@/lib/server";

/** A group order's public state and the terms a fan's pledge is built from. Read through the hub. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such order");
  await payments.reconcileCampaign(id, Date.now(), { maxAgeMs: VIEW_RECONCILE_MS }).catch(() => null);
  const view = await campaignView(id);
  return view ? Response.json(view) : jsonError(404, "No such order");
}

/**
 * Edit a published group order or goal. Only its words for joiners can change: the title, price,
 * target and closing time are the terms people joined on (and the oracle committed to), so they
 * stay fixed. A closed order is not edited at all.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const c = await ownedCampaign(user.id, (await params).id);
  if (!c || c.kind === "ask") return jsonError(404, "No such order");
  if ((c.status !== "open" && c.status !== "filled") || c.deadlineAt.getTime() <= Date.now()) return jsonError(409, "This order has closed, so it can't be changed");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.description !== "string") return jsonError(400, "Send the new description");
  const fixed = Object.keys(body).filter((k) => k !== "description");
  if (fixed.length) return jsonError(400, "Only the description can change after publishing: the price, the target and the closing time are what people joined on");
  const description = body.description.trim();
  if (description.length > GROUP_ORDER_DESCRIPTION_MAX) return jsonError(400, `Keep the description under ${GROUP_ORDER_DESCRIPTION_MAX + 1} characters`);
  const [block] = await db.select({ config: blocks.config }).from(blocks).where(eq(blocks.id, c.blockId));
  if (!block) return jsonError(404, "No such order");
  const before = (block.config as { description?: string } | null)?.description ?? "";
  await db.update(blocks).set({ config: { ...(block.config as object), description } }).where(eq(blocks.id, c.blockId));
  await db.insert(auditLog).values({ actor: `user:${user.id}`, action: "campaign_description", subject: `campaign:${c.id}`, before: { description: before }, after: { description } });
  return Response.json({ ok: true, description });
}
