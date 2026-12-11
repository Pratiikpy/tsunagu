import "server-only";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { mediaAssets } from "@tsunagu/db";
import { db } from "./server";

/**
 * Where encrypted unlock files live. It only ever holds ciphertext (LLD §6.5), so a leak of this
 * directory reveals nothing. One server's disk: a deployment on several servers points MEDIA_DIR at
 * shared storage.
 */
// Runtime data, not part of the build: the ignore comments keep Next's file tracer from bundling
// the whole project into the server output because of these dynamic paths.
const ROOT = resolve(/*turbopackIgnore: true*/ process.env.MEDIA_DIR ?? join(process.cwd(), ".media"));

const pathOf = (key: string): string => {
  if (!/^[0-9a-f-]{36}$/.test(key)) throw new Error("bad storage key");
  return join(/*turbopackIgnore: true*/ ROOT, key);
};

export async function getCiphertext(key: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(pathOf(key)));
}

/** Remove a stored ciphertext (a replaced or abandoned file). A file already gone is fine. */
export async function deleteCiphertext(key: string): Promise<void> {
  await rm(pathOf(key), { force: true });
}

/**
 * A percent-encoded header (a file or chapter name), decoded; null when it is malformed, which the
 * route answers with a 400 instead of a server error (audit 06, L9). An absent header is "".
 */
export function headerText(raw: string | null): string | null {
  try {
    return decodeURIComponent(raw ?? "").trim();
  } catch {
    return null;
  }
}

/**
 * The file type a fan's browser is given for a decrypted file (audit 06, L8): pictures (not SVG),
 * audio, video, PDF and zip keep theirs; anything else, HTML and SVG included, becomes a plain
 * download (`application/octet-stream`), so it can never render as a page on Tsunagu's origin.
 */
export function safeMime(raw: string | null): string {
  const m = (raw ?? "").trim().toLowerCase().slice(0, 100);
  if (/^image\/(jpeg|png|webp|gif|avif)$/.test(m)) return m;
  if (/^(audio|video)\/[a-z0-9.+-]+$/.test(m)) return m;
  if (m === "application/pdf" || m === "application/zip") return m;
  return "application/octet-stream";
}

/** An upload refused before or while it was read; nothing of it is kept. */
export class UploadRefused extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

/**
 * How much encrypted media one creator may keep (MEDIA_QUOTA_BYTES, 2 GiB unless set): the sum of
 * her stored files' sizes (audit 06, M4).
 */
export function mediaQuotaBytes(): number {
  const raw = process.env.MEDIA_QUOTA_BYTES?.trim();
  return raw && /^\d+$/.test(raw) ? Number(raw) : 2 * 1024 * 1024 * 1024;
}

/** What one creator keeps now, in plain bytes as recorded with each file. */
export async function mediaBytesOf(userId: string): Promise<number> {
  const [r] = await db.select({ total: sql<string | null>`sum(${mediaAssets.bytes})` }).from(mediaAssets).where(eq(mediaAssets.userId, userId));
  return Number(r?.total ?? 0);
}

/**
 * Store an encrypted upload from the request body (audit 06, M4). The declared length is checked
 * before anything is read, the body is streamed to disk with a hard cap (never held whole in
 * memory), and the creator's quota is checked first. Returns the storage key, the stored length and
 * the first bytes (the format header) for the caller's check; the caller deletes the file when it
 * refuses it after all.
 */
export async function storeUpload(request: Request, o: { userId: string; maxBytes: number; plainBytes: number }): Promise<{ key: string; length: number; head: string }> {
  const declared = Number(request.headers.get("content-length"));
  if (!Number.isFinite(declared) || declared <= 0) throw new UploadRefused(411, "Say how big the file is");
  if (declared > o.maxBytes) throw new UploadRefused(413, "That file is too big");
  if ((await mediaBytesOf(o.userId)) + o.plainBytes > mediaQuotaBytes()) {
    throw new UploadRefused(413, "Your files have used all the space Tsunagu keeps for you. Remove one you no longer sell, then try again.");
  }
  if (!request.body) throw new UploadRefused(400, "Missing file");
  await mkdir(ROOT, { recursive: true });
  const key = randomUUID();
  const tmp = `${pathOf(key)}.part`;
  const out = createWriteStream(tmp, { flags: "wx" });
  let length = 0;
  try {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > o.maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new UploadRefused(413, "That file is too big");
      }
      if (!out.write(value)) await new Promise<void>((res) => out.once("drain", () => res()));
    }
    await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
    await rename(tmp, pathOf(key));
  } catch (e) {
    out.destroy();
    await rm(tmp, { force: true });
    throw e;
  }
  const fh = await open(pathOf(key), "r");
  try {
    const buf = Buffer.alloc(4);
    await fh.read(buf, 0, 4, 0);
    return { key, length, head: buf.toString("latin1") };
  } finally {
    await fh.close();
  }
}

/**
 * Remove a file the creator replaced, with its record, when no fan can still need it: no one paid
 * for this block since it was uploaded. A file that was sold is kept, so its buyers keep it.
 */
export async function dropReplacedAsset(assetId: string, userId: string, stillNeeded: (uploadedAt: Date) => Promise<boolean>): Promise<void> {
  const [old] = await db.select({ id: mediaAssets.id, key: mediaAssets.storageKey, at: mediaAssets.createdAt }).from(mediaAssets)
    .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.userId, userId)));
  if (!old || (await stillNeeded(old.at))) return;
  // A record something still points at (a purchase) stays, and so does its file.
  const gone = await db.delete(mediaAssets).where(eq(mediaAssets.id, old.id)).returning({ id: mediaAssets.id }).catch(() => []);
  if (gone.length) await deleteCiphertext(old.key);
}

/** Public page pictures (shop photos, unlock covers), kept apart from the ciphertext. */
const IMAGE_ROOT = join(/*turbopackIgnore: true*/ ROOT, "images");

const imagePath = (id: string): string => {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("bad image id");
  return join(/*turbopackIgnore: true*/ IMAGE_ROOT, id);
};

export async function putImage(id: string, bytes: Uint8Array): Promise<void> {
  await mkdir(IMAGE_ROOT, { recursive: true });
  await writeFile(imagePath(id), bytes, { flag: "wx" });
}

export async function getImage(id: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(imagePath(id)));
}
