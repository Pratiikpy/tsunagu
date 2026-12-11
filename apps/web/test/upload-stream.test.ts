import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readCapped, streamToFile, UploadRefused } from "../lib/upload-stream";

/** A body arriving in chunks, as a request body does. */
function body(chunks: number[]): ReadableStream<Uint8Array> {
  return new ReadableStream({ start(c) { for (const n of chunks) c.enqueue(new Uint8Array(n).fill(7)); c.close(); } });
}
const dir = mkdtempSync(join(tmpdir(), "tsunagu-upload-"));
let n = 0;
const target = () => join(dir, `f${n++}`);

describe("streaming an encrypted upload to disk (audit 06 M4, follow-up N1)", () => {
  it("keeps a body of exactly its declared length", async () => {
    const p = target();
    await expect(streamToFile(body([4, 6]), p, { declared: 10, maxBytes: 100 })).resolves.toBe(10);
    expect(readFileSync(p).length).toBe(10);
    expect(existsSync(`${p}.part`)).toBe(false);
  });
  it("refuses a body cut short, leaving nothing (a proxy or a dropped connection truncated it)", async () => {
    const p = target();
    const e = await streamToFile(body([4, 2]), p, { declared: 10, maxBytes: 100 }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(UploadRefused);
    expect((e as UploadRefused).status).toBe(400);
    expect(existsSync(p) || existsSync(`${p}.part`)).toBe(false);
  });
  it("refuses a body longer than declared or than the cap, leaving nothing", async () => {
    for (const [declared, maxBytes] of [[10, 100], [100, 10]] as const) {
      const p = target();
      const e = await streamToFile(body([8, 8]), p, { declared, maxBytes }).catch((x: unknown) => x);
      expect((e as UploadRefused).status).toBe(413);
      expect(existsSync(p) || existsSync(`${p}.part`)).toBe(false);
    }
  });
});

describe("reading a page picture under its cap (follow-up N3)", () => {
  it("returns the bytes when within the cap", async () => {
    expect((await readCapped(body([3, 4]), 10))?.length).toBe(7);
  });
  it("stops at the cap whatever length was declared, chunked included", async () => {
    expect(await readCapped(body([6, 6]), 10)).toBeNull();
  });
});
