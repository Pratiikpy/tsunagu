import { and, eq } from "drizzle-orm";
import { METERED_MAX_CHAPTERS, meteredConfigToJson } from "@tsunagu/core";
import { blocks, mediaAssets } from "@tsunagu/db";
import { putCiphertext } from "@/lib/media-store";
import { meteredBlock } from "@/lib/metered";
import { db, jsonError, requireUser } from "@/lib/server";
import { keptLocal, storedBlockVersion } from "@/lib/block-version";

const CHAPTER_MAX_BYTES = 40 * 1024 * 1024;

/**
 * Add a chapter. Like an unlock, it arrives encrypted from the creator's device with its key sealed
 * for her. The first chapter may be marked free; then its key is stored openly so anyone can play it.
 */
export async function POST(request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const block = await meteredBlock((await params).blockId);
  if (!block || block.userId !== user.id) return jsonError(404, "No such block");
  if (block.config.chapters.length >= METERED_MAX_CHAPTERS) return jsonError(400, `At most ${METERED_MAX_CHAPTERS} chapters`);
  const wrap = request.headers.get("x-creator-wrap") ?? "";
  const title = decodeURIComponent(request.headers.get("x-chapter-title") ?? "").trim().slice(0, 80);
  const mime = (request.headers.get("x-file-type") ?? "").slice(0, 100);
  const plainBytes = Number(request.headers.get("x-plain-bytes"));
  const durationMs = Math.round(Number(request.headers.get("x-duration-ms")));
  const freeKey = request.headers.get("x-free-key");
  const kind: "audio" | "video" | null = mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : null;
  if (!/^[A-Za-z0-9_-]{60,80}$/.test(wrap) || !title || !kind || !Number.isInteger(plainBytes) || plainBytes <= 0 || plainBytes > CHAPTER_MAX_BYTES || !Number.isFinite(durationMs) || durationMs <= 0) {
    return jsonError(400, "Chapters are audio or video files up to 40 MB, each with a title");
  }
  if (block.config.chapters.length > 0 && kind !== block.config.kind) return jsonError(400, `This story is ${block.config.kind}; add ${block.config.kind} chapters`);
  const isFree = block.config.firstFree && block.config.chapters.length === 0;
  if (isFree && !(freeKey && /^[A-Za-z0-9_-]{43}$/.test(freeKey))) return jsonError(400, "The free first chapter needs its key");
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length < 32 || body.length > plainBytes + 16 + 16 * 64 || String.fromCharCode(...body.subarray(0, 4)) !== "TSU1") return jsonError(400, "That file wasn't encrypted by Tsunagu");
  const storageKey = await putCiphertext(body);
  const [asset] = await db.insert(mediaAssets).values({
    userId: user.id, blockId: block.id, kind, storageKey, contentKeyId: "v1", bytes: plainBytes, durationMs, chapterIndex: block.config.chapters.length,
    creatorWrap: wrap, mime, fileName: title,
  }).returning({ id: mediaAssets.id });
  if (!asset) return jsonError(500, "The chapter couldn't be saved");
  const config = { ...block.config, kind, freeKey: isFree ? freeKey : block.config.freeKey, chapters: [...block.config.chapters, { assetId: asset.id, title, durationMs, bytes: plainBytes }] };
  await db.update(blocks).set({ config: { ...meteredConfigToJson(config), ...(await keptLocal(block.id)) } }).where(and(eq(blocks.id, block.id), eq(blocks.userId, user.id)));
  // The editor keeps working on this block: it carries on from the version stored now.
  return Response.json({ assetId: asset.id, index: config.chapters.length - 1, version: await storedBlockVersion(user.id, block.id) }, { status: 201 });
}
