import { describe, expect, test } from "vitest";
import { decryptFile, encryptFile, newContentKey, unlockKeyFromSecret, unwrapForCreator, unwrapKey, wrapForCreator, wrapKey } from "../src/unlock-crypto.js";

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + 7) & 0xff);
const SECRET = `0x${"ab".repeat(32)}`;
const HASH = `0x${"cd".repeat(32)}`;

describe("unlock file encryption", () => {
  test("round-trips empty, one-chunk, exact-boundary and many-chunk files", async () => {
    const key = newContentKey();
    for (const n of [0, 1, 100, 64, 65, 64 * 3, 64 * 3 + 5]) {
      const plain = bytes(n);
      expect(await decryptFile(await encryptFile(plain, key, 64), key)).toEqual(plain);
    }
  });
  test("the server's ciphertext reveals nothing readable and is never the same twice", async () => {
    const key = newContentKey();
    const plain = new TextEncoder().encode("packing day vlog, batch 3");
    const a = await encryptFile(plain, key);
    const b = await encryptFile(plain, key);
    expect(Buffer.from(a).includes(Buffer.from("packing"))).toBe(false);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });
  test("refuses a wrong key, an altered byte, swapped chunks and a cut-short file", async () => {
    const key = newContentKey();
    const sealed = await encryptFile(bytes(64 * 3), key, 64);
    await expect(decryptFile(sealed, newContentKey())).rejects.toThrow();
    const flipped = sealed.slice(); flipped[40] = (flipped[40] ?? 0) ^ 1;
    await expect(decryptFile(flipped, key)).rejects.toThrow();
    const swapped = sealed.slice(); swapped.set(sealed.subarray(16 + 80, 16 + 160), 16); swapped.set(sealed.subarray(16, 16 + 80), 16 + 80);
    await expect(decryptFile(swapped, key)).rejects.toThrow();
    // Dropping the last chunk leaves a non-final chunk marked as last: refused.
    await expect(decryptFile(sealed.subarray(0, 16 + 160), key)).rejects.toThrow();
  });
});

describe("content key wraps", () => {
  test("only the payment's secret opens a pooled wrap, and only for that asset", async () => {
    const content = newContentKey();
    const wrap = await wrapKey(await unlockKeyFromSecret(SECRET, HASH, "asset-1"), content);
    expect(await unwrapKey(await unlockKeyFromSecret(SECRET, HASH, "asset-1"), wrap)).toEqual(content);
    await expect(unwrapKey(await unlockKeyFromSecret(`0x${"ac".repeat(32)}`, HASH, "asset-1"), wrap)).rejects.toThrow();
    await expect(unwrapKey(await unlockKeyFromSecret(SECRET, HASH, "asset-2"), wrap)).rejects.toThrow();
  });
  test("the creator's wrap opens with her kit key and nothing else", async () => {
    const kitKey = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const content = newContentKey();
    const kit = await kitKey();
    const wrap = await wrapForCreator(kit, content);
    expect(await unwrapForCreator(kit, wrap)).toEqual(content);
    await expect(unwrapForCreator(await kitKey(), wrap)).rejects.toThrow();
    await expect(unwrapForCreator(kit, "short")).rejects.toThrow();
  });
});
