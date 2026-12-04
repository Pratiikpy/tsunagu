/**
 * The recovery kit's encryption (ADR-14, LLD §6.7a). The key comes from the user's passkey
 * through the WebAuthn PRF extension, so the server only ever stores ciphertext, and the kit
 * opens on any device where the same passkey is available.
 */

/** Salt for the PRF evaluation (`extensions.prf.eval.first`). Changing it orphans every kit. */
export const KIT_PRF_SALT = new TextEncoder().encode("tsunagu-kit-v1");
const INFO = new TextEncoder().encode("tsunagu recovery kit AES-256-GCM");

export interface SealedKit {
  /** Monotonic: the server keeps only the newest and refuses an older one. Authenticated. */
  readonly version: number;
  readonly iv: string;
  readonly ciphertext: string;
}

const toB64 = (u: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const aad = (version: number): Uint8Array<ArrayBuffer> => new TextEncoder().encode(`tsunagu-kit|v=${version}`);

/** Derive the AES key from the 32-byte PRF output with HKDF-SHA-256. */
export async function kitKeyFromPrf(prfOutput: Uint8Array): Promise<CryptoKey> {
  if (prfOutput.length !== 32) {
    throw new RangeError("The passkey PRF output must be 32 bytes");
  }
  const ikm = await crypto.subtle.importKey("raw", new Uint8Array(prfOutput), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(KIT_PRF_SALT), info: INFO }, ikm,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function sealKit(kitJson: string, key: CryptoKey, version: number): Promise<SealedKit> {
  if (!Number.isSafeInteger(version) || version < 0) {
    throw new RangeError("Kit version must be a non-negative integer");
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(version) }, key, new TextEncoder().encode(kitJson));
  return { version, iv: toB64(iv), ciphertext: toB64(new Uint8Array(ct)) };
}

export async function openKit(sealed: SealedKit, key: CryptoKey): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(sealed.iv), additionalData: aad(sealed.version) }, key, fromB64(sealed.ciphertext));
  return new TextDecoder().decode(plain);
}
