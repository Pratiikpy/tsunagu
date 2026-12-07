import { and, eq, inArray } from "drizzle-orm";
import { blocks } from "@tsunagu/db";
import { listBlocks } from "@/lib/blocks";
import { builderBlocks } from "@/lib/page-blocks";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * Set the page order. `scope: "page"` (the phone's block list and the desktop builder) names every
 * block on the creator's page, in their new order. Without a scope (clients from before the phone
 * listed every block) the list names exactly the creator's tip jars, and they swap among the places
 * tip jars already hold, so the other blocks keep theirs. Either way a list that doesn't match what
 * is stored is refused: the page changed.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { ids?: unknown; scope?: unknown } | null;
  if (!body || !Array.isArray(body.ids) || !body.ids.every((x) => typeof x === "string")) return jsonError(400, "Malformed request");
  if (body.scope !== undefined && body.scope !== "page") return jsonError(400, "Unknown scope");
  const ids = body.ids as string[];
  const page = body.scope === "page";
  const current = page ? (await builderBlocks(user.id)).map((b) => b.id) : (await listBlocks(user.id, { liveOnly: false })).map((b) => b.id);
  if (ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every((id) => current.includes(id))) {
    return jsonError(409, "Your blocks changed. Reload and try again.");
  }
  // The places to fill: the whole page from the top, or the slots the tip jars hold now.
  const slots = page
    ? ids.map((_, i) => i)
    : (await db.select({ position: blocks.position }).from(blocks).where(and(eq(blocks.userId, user.id), inArray(blocks.id, ids))))
      .map((r) => r.position).sort((a, b) => a - b)
      // Two tip jars sharing a place would keep their old order; give each its own.
      .reduce<number[]>((out, p) => [...out, out.length > 0 && p <= (out.at(-1) ?? p) ? (out.at(-1) ?? p) + 1 : p], []);
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) {
      await tx.update(blocks).set({ position: slots[i] ?? i }).where(and(eq(blocks.id, id), eq(blocks.userId, user.id)));
    }
  });
  return Response.json({ ok: true });
}
