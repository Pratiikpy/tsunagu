import "server-only";
import { and, eq, isNull, lte } from "drizzle-orm";
import { clubPostKeys, clubPosts, mediaAssets } from "@tsunagu/db";
import type { PostAccess } from "./club-posts";
import { db } from "./server";

/** A post's attached file as a reader sees it before opening it (ADR-224). */
export interface PostFile { assetId: string; fileName: string; mime: string; bytes: number }

/**
 * The file a reader may open: it belongs to this club, is attached to a post, and that post is one
 * the reader may see now (a keepsake pass only opens posts up to the end of its month). Null otherwise.
 */
export async function readableFile(blockId: string, assetId: string, access: PostAccess): Promise<{ storageKey: string; sealedKey: string; mime: string; fileName: string } | null> {
  if (!access.read || !/^[0-9a-f-]{36}$/.test(assetId)) return null;
  const [r] = await db.select({ storageKey: mediaAssets.storageKey, mime: mediaAssets.mime, fileName: mediaAssets.fileName, sealedKey: clubPostKeys.sealedKey })
    .from(clubPosts)
    .innerJoin(mediaAssets, eq(mediaAssets.id, clubPosts.mediaAssetId))
    .innerJoin(clubPostKeys, eq(clubPostKeys.mediaAssetId, mediaAssets.id))
    .where(and(eq(clubPosts.blockId, blockId), eq(clubPosts.mediaAssetId, assetId), eq(clubPostKeys.blockId, blockId),
      access.until ? lte(clubPosts.createdAt, access.until) : undefined));
  return r ? { storageKey: r.storageKey, sealedKey: r.sealedKey, mime: r.mime ?? "application/octet-stream", fileName: r.fileName ?? "file" } : null;
}

/** An uploaded file of this creator's club that no post has taken yet, or null. */
export async function attachableFile(blockId: string, userId: string, assetId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/.test(assetId)) return null;
  const [r] = await db.select({ id: mediaAssets.id }).from(mediaAssets)
    .innerJoin(clubPostKeys, eq(clubPostKeys.mediaAssetId, mediaAssets.id))
    .leftJoin(clubPosts, eq(clubPosts.mediaAssetId, mediaAssets.id))
    .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.userId, userId), eq(mediaAssets.blockId, blockId), eq(clubPostKeys.blockId, blockId), isNull(clubPosts.id)));
  return r?.id ?? null;
}
