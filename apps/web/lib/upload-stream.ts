import { createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";

/** An upload refused before or while it was read; nothing of it is kept. */
export class UploadRefused extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

/**
 * Stream a request body to `path` (written as `path.part`, renamed when complete). Refused, with
 * nothing left behind, when it grows past `maxBytes` or ends at a length other than the one it
 * declared: a body cut short (a dropped connection, or any layer that truncates it) is never kept
 * as if it were the whole file.
 */
export async function streamToFile(body: ReadableStream<Uint8Array>, path: string, o: { declared: number; maxBytes: number }): Promise<number> {
  const tmp = `${path}.part`;
  const out = createWriteStream(tmp, { flags: "wx" });
  let length = 0;
  try {
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > o.maxBytes || length > o.declared) {
        await reader.cancel().catch(() => undefined);
        throw new UploadRefused(413, "That file is too big");
      }
      if (!out.write(value)) await new Promise<void>((res) => out.once("drain", () => res()));
    }
    if (length !== o.declared) throw new UploadRefused(400, "The file didn't arrive whole. Try again.");
    await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
    await rename(tmp, path);
    return length;
  } catch (e) {
    // Wait for the file to close (it may still be opening) before removing it, or it outlives the rm.
    if (!out.closed) await new Promise<void>((res) => { out.once("close", () => res()); out.destroy(); });
    await rm(tmp, { force: true });
    throw e;
  }
}

/**
 * Read a small body (a page picture) into memory, refusing it as soon as it passes `maxBytes`
 * instead of reading whatever was sent: a body without a declared length (chunked) is held to the
 * same cap as one with it. Null when it is too big.
 */
export async function readCapped(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out;
}
