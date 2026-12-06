import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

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

export async function putCiphertext(bytes: Uint8Array): Promise<string> {
  await mkdir(ROOT, { recursive: true });
  const key = randomUUID();
  await writeFile(pathOf(key), bytes, { flag: "wx" });
  return key;
}

export async function getCiphertext(key: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(pathOf(key)));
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
