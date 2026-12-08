import { and, eq, inArray, notInArray } from "drizzle-orm";
import { validateSplit } from "@tsunagu/core";
import { blocks, pockets, splitRules, users } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * Save the creator's split (C_EditSplit): collaborators by their Tsunagu name with a percentage each,
 * applied to the blocks she picks. The owner keeps the rest. Sales already paid keep the split they
 * landed with; a change applies to payments from now on.
 */
export async function PUT(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { recipients?: unknown; blockIds?: unknown } | null;
  if (!body || !Array.isArray(body.recipients) || !Array.isArray(body.blockIds)) return jsonError(400, "Missing split details");
  const wanted = (body.recipients as Array<{ handle?: unknown; percent?: unknown }>).map((r) => ({
    handle: typeof r.handle === "string" ? r.handle.trim().replace(/^tsunagu\//, "").toLowerCase() : "",
    bp: typeof r.percent === "number" ? Math.round(r.percent * 100) : NaN,
  }));
  const blockIds = (body.blockIds as unknown[]).filter((b): b is string => typeof b === "string" && /^[0-9a-f-]{36}$/.test(b));
  const found = wanted.length ? await db.select({ id: users.id, handle: users.handle }).from(users).where(inArray(users.handle, wanted.map((w) => w.handle))) : [];
  const idOf = new Map(found.map((f) => [f.handle, f.id]));
  const missing = wanted.find((w) => !idOf.has(w.handle));
  if (missing) return jsonError(400, `No one has the name tsunagu/${missing.handle || "…"}`);
  const shares = wanted.map((w) => ({ userId: idOf.get(w.handle) as string, basisPoints: w.bp }));
  // A share can only be sent to someone with a pocket (TEST-PLAN §3): refuse the rule until they have one.
  if (shares.length) {
    const withPocket = new Set((await db.select({ userId: pockets.userId }).from(pockets)
      .where(and(inArray(pockets.userId, shares.map((s) => s.userId)), eq(pockets.status, "active"), eq(pockets.role, "main")))).map((p) => p.userId));
    const noPocket = wanted.find((w) => !withPocket.has(idOf.get(w.handle) as string));
    if (noPocket) return jsonError(400, `tsunagu/${noPocket.handle} hasn't set up a pocket yet, so they can't be paid a share. Nothing was saved; ask them to open Tsunagu first.`);
  }
  if (blockIds.length > 0) {
    const check = validateSplit(shares, user.id);
    if (!check.ok) return jsonError(400, check.reason);
  }
  const own = blockIds.length ? await db.select({ id: blocks.id }).from(blocks).where(and(eq(blocks.userId, user.id), inArray(blocks.id, blockIds))) : [];
  if (own.length !== blockIds.length) return jsonError(400, "Pick from your own blocks");
  const recipients = shares.map((s) => ({ user_id: s.userId, basis_points: s.basisPoints }));
  await db.transaction(async (tx) => {
    // Blocks no longer picked stop splitting; picked ones get the current shares.
    await tx.delete(splitRules).where(and(eq(splitRules.userId, user.id), blockIds.length ? notInArray(splitRules.blockId, blockIds) : undefined));
    for (const blockId of blockIds) {
      await tx.insert(splitRules).values({ userId: user.id, blockId, recipients })
        .onConflictDoUpdate({ target: splitRules.blockId, set: { recipients, updatedAt: new Date() } });
    }
  });
  return Response.json({ ok: true });
}
