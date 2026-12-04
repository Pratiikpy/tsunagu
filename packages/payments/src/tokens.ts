import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Tenant tokens are encrypted at rest with AES-256-GCM. The key is 32 bytes of hex (TOKEN_KEY). */
export function tokenCipher(keyHex: string) {
  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32) throw new Error("TOKEN_KEY must be 32 bytes of hex");
  return {
    encrypt(token: string): string {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      const ct = Buffer.concat([c.update(token, "utf8"), c.final()]);
      return [iv, c.getAuthTag(), ct].map((b) => b.toString("base64url")).join(".");
    },
    decrypt(sealed: string): string {
      const [iv, tag, ct] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
      if (!iv || !tag || !ct) throw new Error("malformed token ciphertext");
      const d = createDecipheriv("aes-256-gcm", key, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(ct), d.final()]).toString("utf8");
    },
  };
}

export type TokenCipher = ReturnType<typeof tokenCipher>;
