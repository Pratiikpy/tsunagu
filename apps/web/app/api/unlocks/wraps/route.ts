import { and, eq, inArray, isNull } from "drizzle-orm";
import { hashPool, mediaAssets } from "@tsunagu/db";
import { activePocket, pocketRole } from "@/lib/payments";
import { db, jsonError, requireUser } from "@/lib/server";
import { listMeteredBlocks } from "@/lib/metered";
import { listUnlockBlocks } from "@/lib/unlocks";

/**
 * The creator's pocket seals each unlock's content key to each unused pooled hash, so a fan who pays
 * with that hash can open it. GET lists what is still missing; POST stores the sealed keys.
 */
/** Only the calling pocket's own hashes: their secrets are on that device, not the other one. */
async function poolFilter(userId: string, request: Request) {
  const role = pocketRole(request);
  if (role === "main") return isNull(hashPool.pocketId);
  const helper = await activePocket(userId, "helper");
  return helper ? eq(hashPool.pocketId, helper.id) : eq(hashPool.pocketId, "00000000-0000-0000-0000-000000000000");
}

export async function GET(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  // Every sold file: each unlock and each paid chapter (a free first chapter needs no seal).
  const unlockIds = (await listUnlockBlocks(user.id, { liveOnly: false })).map((b) => b.config.assetId).filter((a): a is string => Boolean(a));
  const chapterIds = (await listMeteredBlocks(user.id, { liveOnly: false })).flatMap((b) => b.config.chapters.slice(b.config.firstFree ? 1 : 0).map((c) => c.assetId));
  const ids = [...unlockIds, ...chapterIds];
  if (ids.length === 0) return Response.json({ assets: [], pool: [] });
  const assets = await db.select({ id: mediaAssets.id, creatorWrap: mediaAssets.creatorWrap }).from(mediaAssets)
    .where(and(eq(mediaAssets.userId, user.id), inArray(mediaAssets.id, ids)));
  const pool = await db.select({ hash: hashPool.paymentHash, wrapped: hashPool.wrappedKeys }).from(hashPool)
    .where(and(eq(hashPool.userId, user.id), isNull(hashPool.usedByRequestId), await poolFilter(user.id, request)));
  return Response.json({
    assets,
    pool: pool.map((p) => ({ hash: p.hash, missing: assets.map((a) => a.id).filter((id) => !(p.wrapped as Record<string, string> | null)?.[id]) }))
      .filter((p) => p.missing.length > 0),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { wraps?: Array<{ hash?: unknown; assetId?: unknown; wrap?: unknown }> } | null;
  const wraps = (body?.wraps ?? []).filter((w): w is { hash: string; assetId: string; wrap: string } =>
    typeof w.hash === "string" && /^0x[0-9a-f]{64}$/.test(w.hash) && typeof w.assetId === "string" && /^[0-9a-f-]{36}$/.test(w.assetId)
    && typeof w.wrap === "string" && /^[A-Za-z0-9_-]{60,80}$/.test(w.wrap));
  if (wraps.length === 0 || wraps.length > 500) return jsonError(400, "No sealed keys to store");
  const mine = new Set((await db.select({ id: mediaAssets.id }).from(mediaAssets).where(eq(mediaAssets.userId, user.id))).map((a) => a.id));
  let stored = 0;
  const pocketCond = await poolFilter(user.id, request);
  await db.transaction(async (tx) => {
    const byHash = new Map<string, typeof wraps>();
    for (const w of wraps) if (mine.has(w.assetId)) byHash.set(w.hash, [...(byHash.get(w.hash) ?? []), w]);
    for (const [hash, group] of byHash) {
      const [row] = await tx.select({ id: hashPool.id, wrapped: hashPool.wrappedKeys }).from(hashPool)
        .where(and(eq(hashPool.userId, user.id), eq(hashPool.paymentHash, hash), isNull(hashPool.usedByRequestId), pocketCond)).for("update");
      if (!row) continue;
      const next = { ...((row.wrapped as Record<string, string> | null) ?? {}) };
      for (const w of group) { next[w.assetId] = w.wrap; stored++; }
      await tx.update(hashPool).set({ wrappedKeys: next }).where(eq(hashPool.id, row.id));
    }
  });
  return Response.json({ stored });
}
