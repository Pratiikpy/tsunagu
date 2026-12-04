import { and, eq } from "drizzle-orm";
import { blocks } from "@tsunagu/db";
import { listBlocks } from "@/lib/blocks";
import { db, jsonError, requireUser } from "@/lib/server";

/** Set the page order. The list must name exactly the creator's current blocks, once each. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  if (!body || !Array.isArray(body.ids) || !body.ids.every((x) => typeof x === "string")) return jsonError(400, "Malformed request");
  const ids = body.ids as string[];
  const current = (await listBlocks(user.id, { liveOnly: false })).map((b) => b.id);
  if (ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every((id) => current.includes(id))) {
    return jsonError(409, "Your blocks changed. Reload and try again.");
  }
  await db.transaction(async (tx) => {
    for (const [position, id] of ids.entries()) {
      await tx.update(blocks).set({ position }).where(and(eq(blocks.id, id), eq(blocks.userId, user.id)));
    }
  });
  return Response.json({ ok: true });
}
