/**
 * Unlock encryption (LLD §6.5). A file is encrypted on the creator's device with a random content
 * key; the server only ever stores ciphertext. The content key is stored wrapped, never in the clear:
 *
 * - once for the creator, under her passkey's kit key (a non-extractable AES-GCM key, also used for
 *   her recovery kit; a separate additional-data label keeps the two uses apart);
 * - once per pooled payment hash, under a key derived from that hash's secret. A fan learns the
 *   secret only by paying (it is the payment's preimage), so paying is what opens the file.
 *
 * File format: "TSU1" | chunk size (u32 BE) | 8-byte nonce prefix | chunks. Each chunk is AES-256-GCM
 * with nonce = prefix | counter (u32 BE), and authenticates the header, its index and whether it is
 * the last chunk, so chunks cannot be reordered, dropped, or the file cut short undetected.
 */

const MAGIC = [0x54, 0x53, 0x55, 0x31]; // "TSU1"
const HEADER_BYTES = 16;
const TAG_BYTES = 16;
export const UNLOCK_CHUNK_BYTES = 1 << 20;
const WRAP_AAD = new TextEncoder().encode("tsunagu/wrap/v1");
const CREATOR_WRAP_AAD = new TextEncoder().encode("tsunagu/creator-content-key/v1");

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;
const enc = new TextEncoder();

function hexBytes(hex: string): Uint8Array {
  const h = hex.replace(/^0x/, "");
  if (!/^[0-9a-f]*$/i.test(h) || h.length % 2) throw new Error("not hex");
  return Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(text: string): Uint8Array {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** Copy into a fresh ArrayBuffer-backed array, as WebCrypto's types require. */
const buf = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);

async function aesKey(raw: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  if (raw.length !== 32) throw new Error("keys are 32 bytes");
  return subtle().importKey("raw", buf(raw), "AES-GCM", false, usage);
}

async function hkdf(ikm: Uint8Array, salt: Uint8Array, info: string): Promise<Uint8Array> {
  const base = await subtle().importKey("raw", buf(ikm), "HKDF", false, ["deriveBits"]);
  const bits = await subtle().deriveBits({ name: "HKDF", hash: "SHA-256", salt: buf(salt), info: buf(enc.encode(info)) }, base, 256);
  return new Uint8Array(bits);
}

export function newContentKey(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(32));
}

/** The key that opens an asset's wrap for one pooled hash: only the payment's secret derives it. */
export function unlockKeyFromSecret(secretHex: string, paymentHashHex: string, assetId: string): Promise<Uint8Array> {
  return hkdf(hexBytes(secretHex), hexBytes(paymentHashHex), `tsunagu/unlock/v1:${assetId}`);
}

async function sealWith(key: CryptoKey, contentKey: Uint8Array, aad: Uint8Array): Promise<string> {
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv: nonce, additionalData: buf(aad) }, key, buf(contentKey)));
  const out = new Uint8Array(12 + sealed.length);
  out.set(nonce); out.set(sealed, 12);
  return b64url(out);
}

async function openWith(key: CryptoKey, wrapped: string, aad: Uint8Array): Promise<Uint8Array> {
  const raw = fromB64url(wrapped);
  if (raw.length !== 12 + 32 + TAG_BYTES) throw new Error("malformed wrap");
  return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: buf(raw.slice(0, 12)), additionalData: buf(aad) }, key, buf(raw.slice(12))));
}

/** Seal a content key under a wrapping key: base64url(nonce | AES-GCM ciphertext). */
export async function wrapKey(wrappingKey: Uint8Array, contentKey: Uint8Array): Promise<string> {
  return sealWith(await aesKey(wrappingKey, ["encrypt"]), contentKey, WRAP_AAD);
}

/** Open a wrap. Throws if the key is wrong or the wrap was altered. */
export async function unwrapKey(wrappingKey: Uint8Array, wrapped: string): Promise<Uint8Array> {
  return openWith(await aesKey(wrappingKey, ["decrypt"]), wrapped, WRAP_AAD);
}

/** Seal a content key for the creator under her kit key, so any of her devices can reopen it. */
export async function wrapForCreator(kitKey: CryptoKey, contentKey: Uint8Array): Promise<string> {
  return sealWith(kitKey, contentKey, CREATOR_WRAP_AAD);
}

export async function unwrapForCreator(kitKey: CryptoKey, wrapped: string): Promise<Uint8Array> {
  return openWith(kitKey, wrapped, CREATOR_WRAP_AAD);
}

function chunkNonce(prefix: Uint8Array, index: number): Uint8Array<ArrayBuffer> {
  const n = new Uint8Array(12);
  n.set(prefix); new DataView(n.buffer).setUint32(8, index);
  return n;
}

function chunkAad(header: Uint8Array, index: number, last: boolean): Uint8Array<ArrayBuffer> {
  const a = new Uint8Array(HEADER_BYTES + 5);
  a.set(header); new DataView(a.buffer).setUint32(HEADER_BYTES, index); a[HEADER_BYTES + 4] = last ? 1 : 0;
  return a;
}

/** Encrypt a whole file with its content key. */
export async function encryptFile(plain: Uint8Array, contentKey: Uint8Array, chunkBytes = UNLOCK_CHUNK_BYTES): Promise<Uint8Array> {
  const key = await aesKey(contentKey, ["encrypt"]);
  const header = new Uint8Array(HEADER_BYTES);
  header.set(MAGIC); new DataView(header.buffer).setUint32(4, chunkBytes);
  header.set(globalThis.crypto.getRandomValues(new Uint8Array(8)), 8);
  const chunks = Math.max(1, Math.ceil(plain.length / chunkBytes));
  const out = new Uint8Array(HEADER_BYTES + plain.length + chunks * TAG_BYTES);
  out.set(header);
  let at = HEADER_BYTES;
  for (let i = 0; i < chunks; i++) {
    const piece = plain.subarray(i * chunkBytes, Math.min(plain.length, (i + 1) * chunkBytes));
    const sealed = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv: chunkNonce(header.subarray(8), i), additionalData: chunkAad(header, i, i === chunks - 1) }, key, buf(piece)));
    out.set(sealed, at); at += sealed.length;
  }
  return out;
}

/** Decrypt a whole file. Throws on a wrong key, any altered byte, reordering or truncation. */
export async function decryptFile(sealed: Uint8Array, contentKey: Uint8Array): Promise<Uint8Array> {
  if (sealed.length < HEADER_BYTES + TAG_BYTES || MAGIC.some((m, i) => sealed[i] !== m)) throw new Error("not an unlock file");
  const header = sealed.subarray(0, HEADER_BYTES);
  const chunkBytes = new DataView(header.buffer, header.byteOffset, HEADER_BYTES).getUint32(4);
  if (chunkBytes === 0 || chunkBytes > 64 * UNLOCK_CHUNK_BYTES) throw new Error("not an unlock file");
  const key = await aesKey(contentKey, ["decrypt"]);
  const parts: Uint8Array[] = [];
  let at = HEADER_BYTES, i = 0, total = 0;
  while (at < sealed.length) {
    const remaining = sealed.length - at;
    const last = remaining <= chunkBytes + TAG_BYTES;
    const size = last ? remaining : chunkBytes + TAG_BYTES;
    const plain = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: chunkNonce(header.subarray(8), i), additionalData: chunkAad(header, i, last) }, key, buf(sealed.subarray(at, at + size))));
    parts.push(plain); total += plain.length; at += size; i++;
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
