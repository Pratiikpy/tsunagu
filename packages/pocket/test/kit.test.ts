import { describe, expect, test } from "vitest";
import { KIT_PRF_SALT, kitKeyFromPrf, openKit, sealKit } from "../src/kit.js";

const prf = () => crypto.getRandomValues(new Uint8Array(32));
const KIT = JSON.stringify({ v: 1, root: "ab".repeat(32), store: "00", state: {} });

describe("recovery kit encryption (ADR-14)", () => {
  test("seals and opens with the same passkey PRF output", async () => {
    const out = prf();
    const sealed = await sealKit(KIT, await kitKeyFromPrf(out), 3);
    expect(sealed.version).toBe(3);
    expect(sealed.ciphertext).not.toContain("abab");
    expect(await openKit(sealed, await kitKeyFromPrf(out))).toBe(KIT);
  });

  test("a different passkey cannot open it", async () => {
    const sealed = await sealKit(KIT, await kitKeyFromPrf(prf()), 1);
    await expect(openKit(sealed, await kitKeyFromPrf(prf()))).rejects.toThrow();
  });

  test("tampering with the ciphertext, the IV or the version is detected", async () => {
    const key = await kitKeyFromPrf(prf());
    const sealed = await sealKit(KIT, key, 7);
    const flip = (b64: string) => { const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); u[0] = (u[0] ?? 0) ^ 1; return btoa(String.fromCharCode(...u)); };
    await expect(openKit({ ...sealed, ciphertext: flip(sealed.ciphertext) }, key)).rejects.toThrow();
    await expect(openKit({ ...sealed, iv: flip(sealed.iv) }, key)).rejects.toThrow();
    // The version is authenticated: the server cannot hand back an older kit relabelled as newer.
    await expect(openKit({ ...sealed, version: 8 }, key)).rejects.toThrow();
  });

  test("every seal uses a fresh IV", async () => {
    const key = await kitKeyFromPrf(prf());
    const a = await sealKit(KIT, key, 1);
    const b = await sealKit(KIT, key, 1);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  test("the PRF salt is fixed and versioned", () => {
    expect(new TextDecoder().decode(KIT_PRF_SALT)).toBe("tsunagu-kit-v1");
  });

  test("rejects a PRF output that is not 32 bytes", async () => {
    await expect(kitKeyFromPrf(new Uint8Array(16))).rejects.toThrow();
  });
});
