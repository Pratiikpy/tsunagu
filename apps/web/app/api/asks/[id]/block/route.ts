import { requestBlocks } from "@tsunagu/db";
import { askView } from "@/lib/asks";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * The creator blocks this request's asker from sending her more requests (ADR-226). Declining the
 * request itself (and giving the money back) is its own step, so nothing is ever kept by blocking.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await askView((await params).id);
  if (!view || view.creatorId !== user.id || !view.askerId) return jsonError(404, "No such request");
  await db.insert(requestBlocks).values({ creatorUserId: user.id, blockedUserId: view.askerId }).onConflictDoNothing();
  return Response.json({ blocked: true });
}
