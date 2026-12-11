import { ASSETS, type AssetId } from "./assets.js";
import { SHANNONS_PER_CKB } from "./money.js";

/**
 * Owned receipts (PLAN 10.4): a paid receipt kept on chain as a Spore, in the buyer's own wallet.
 *
 * The Spore's content is a compact binary record, never the item itself: what kind of purchase,
 * when, how much, the Fiber payment's hash, a SHA-256 of the item's description, and the receipt's
 * public number, so whoever holds it can find the receipt again. Hashes are stored as raw bytes, so
 * a receipt is about 90 bytes and its Spore cell locks about 300 CKB, all of it returned on melt.
 *
 * Layout, version 1 (all integers big-endian):
 *
 * | offset | bytes | field |
 * |---|---|---|
 * | 0 | 1 | version (1) |
 * | 1 | 1 | kind: 1 unlock, 2 membership, 3 limited edition |
 * | 2 | 4 | paid at, Unix seconds |
 * | 6 | 1 | asset: 0 CKB, 1 RUSD, 2 wBTC |
 * | 7 | 8 | amount in the asset's base unit |
 * | 15 | 32 | Fiber payment hash |
 * | 47 | 32 | item hash: SHA-256 of the item descriptor |
 * | 79 | 1 | receipt number: length, with bit 7 set when stored as raw base64url bytes |
 * | 80 | n | receipt number |
 * | then | 4 | membership: paid until, Unix seconds |
 * | then | 4+4+2 | limited edition: first number, edition size, how many |
 */

export const KEEPSAKE_CONTENT_TYPE = "application/tsunagu-receipt";
export const KEEPSAKE_KINDS = ["unlock", "membership", "edition"] as const;
export type KeepsakeKind = (typeof KEEPSAKE_KINDS)[number];

/**
 * Capacity kept in the Spore above what its bytes occupy, so whoever holds it can give it on (the
 * fee comes out of the cell) even with no other CKB in their wallet. It comes back on melt too.
 */
export const KEEPSAKE_MARGIN_SHANNONS = SHANNONS_PER_CKB;

export interface KeepsakeReceipt {
  readonly kind: KeepsakeKind;
  /** When the payment landed. */
  readonly paidAt: Date;
  readonly asset: AssetId;
  /** Base units of the asset (shannons for CKB). */
  readonly amount: bigint;
  /** The Fiber payment hash, 0x and 64 hex digits. */
  readonly paymentHash: string;
  /** SHA-256 of the item descriptor, 0x and 64 hex digits. */
  readonly itemHash: string;
  /** The public receipt number (`/r/<slug>`). */
  readonly slug: string;
  /** Membership: the end of the paid month this receipt bought. */
  readonly validUntil?: Date;
  /** Limited edition: this order's first number, the edition's size and how many it bought. */
  readonly edition?: { readonly first: number; readonly of: number; readonly quantity: number };
}

const VERSION = 1;
const KIND_CODE: Record<KeepsakeKind, number> = { unlock: 1, membership: 2, edition: 3 };
const SLUG_RE = /^[A-Za-z0-9_-]{6,40}$/;
const HASH_RE = /^0x[0-9a-f]{64}$/;
const U32 = 0xffff_ffff;
const U64 = (1n << 64n) - 1n;

function hexToBytes(hex: string): Uint8Array {
  const h = hex.slice(2);
  return Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));
}
const bytesToHex = (b: Uint8Array): string => `0x${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;

const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** A base64url slug whose length is a multiple of 4 round-trips through raw bytes exactly. */
function slugToRaw(slug: string): Uint8Array | null {
  if (slug.length % 4 !== 0) return null;
  const out: number[] = [];
  for (let i = 0; i < slug.length; i += 4) {
    const n = [0, 1, 2, 3].reduce((acc, j) => (acc << 6) | B64URL.indexOf(slug[i + j] as string), 0);
    out.push((n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
  }
  const raw = Uint8Array.from(out);
  return rawToSlug(raw) === slug ? raw : null;
}

function rawToSlug(raw: Uint8Array): string {
  let s = "";
  for (let i = 0; i + 2 < raw.length; i += 3) {
    const n = ((raw[i] as number) << 16) | ((raw[i + 1] as number) << 8) | (raw[i + 2] as number);
    s += [18, 12, 6, 0].map((sh) => B64URL[(n >> sh) & 63]).join("");
  }
  return s;
}

/** Why a receipt can't be encoded, or null. */
export function keepsakeReceiptProblem(r: KeepsakeReceipt): string | null {
  if (!KEEPSAKE_KINDS.includes(r.kind)) return "unknown kind";
  const at = Math.floor(r.paidAt.getTime() / 1000);
  if (!Number.isInteger(at) || at < 0 || at > U32) return "paid time out of range";
  if (!ASSETS.includes(r.asset)) return "unknown asset";
  if (r.amount <= 0n || r.amount > U64) return "amount out of range";
  if (!HASH_RE.test(r.paymentHash)) return "payment hash is not 32 bytes of hex";
  if (!HASH_RE.test(r.itemHash)) return "item hash is not 32 bytes of hex";
  if (!SLUG_RE.test(r.slug)) return "receipt number is not a receipt slug";
  if (r.kind === "membership") {
    const until = r.validUntil ? Math.floor(r.validUntil.getTime() / 1000) : NaN;
    if (!Number.isInteger(until) || until <= 0 || until > U32) return "membership needs its paid-until time";
  }
  if (r.kind === "edition") {
    const e = r.edition;
    if (!e || ![e.first, e.of, e.quantity].every(Number.isInteger) || e.first < 1 || e.of < 1 || e.of > U32 || e.quantity < 1 || e.quantity > 0xffff || e.first + e.quantity - 1 > e.of) {
      return "edition numbers out of range";
    }
  }
  return null;
}

/** The Spore content for a receipt. Throws on a receipt that can't be represented. */
export function encodeKeepsakeContent(r: KeepsakeReceipt): Uint8Array {
  const problem = keepsakeReceiptProblem(r);
  if (problem) throw new Error(`keepsake receipt: ${problem}`);
  const raw = slugToRaw(r.slug);
  const slug = raw ?? new TextEncoder().encode(r.slug);
  const extra = r.kind === "membership" ? 4 : r.kind === "edition" ? 10 : 0;
  const out = new Uint8Array(80 + slug.length + extra);
  const view = new DataView(out.buffer);
  out[0] = VERSION;
  out[1] = KIND_CODE[r.kind];
  view.setUint32(2, Math.floor(r.paidAt.getTime() / 1000));
  out[6] = ASSETS.indexOf(r.asset);
  view.setBigUint64(7, r.amount);
  out.set(hexToBytes(r.paymentHash), 15);
  out.set(hexToBytes(r.itemHash), 47);
  out[79] = slug.length | (raw ? 0x80 : 0);
  out.set(slug, 80);
  const at = 80 + slug.length;
  if (r.kind === "membership") view.setUint32(at, Math.floor((r.validUntil as Date).getTime() / 1000));
  if (r.kind === "edition") {
    const e = r.edition as NonNullable<KeepsakeReceipt["edition"]>;
    view.setUint32(at, e.first);
    view.setUint32(at + 4, e.of);
    view.setUint16(at + 8, e.quantity);
  }
  return out;
}

/** Read a Spore's content back as a receipt; null when it isn't a version 1 Tsunagu receipt. */
export function decodeKeepsakeContent(bytes: Uint8Array): KeepsakeReceipt | null {
  if (bytes.length < 81 || bytes[0] !== VERSION) return null;
  const kind = KEEPSAKE_KINDS.find((k) => KIND_CODE[k] === bytes[1]);
  const asset = ASSETS[bytes[6] as number];
  if (!kind || !asset) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const slugByte = bytes[79] as number;
  const slugLength = slugByte & 0x7f;
  const extra = kind === "membership" ? 4 : kind === "edition" ? 10 : 0;
  if (bytes.length !== 80 + slugLength + extra) return null;
  const slugBytes = bytes.subarray(80, 80 + slugLength);
  const slug = slugByte & 0x80 ? rawToSlug(slugBytes) : new TextDecoder("utf-8", { fatal: false }).decode(slugBytes);
  const at = 80 + slugLength;
  const receipt: KeepsakeReceipt = {
    kind, asset, slug,
    paidAt: new Date(view.getUint32(2) * 1000),
    amount: view.getBigUint64(7),
    paymentHash: bytesToHex(bytes.subarray(15, 47)),
    itemHash: bytesToHex(bytes.subarray(47, 79)),
    ...(kind === "membership" ? { validUntil: new Date(view.getUint32(at) * 1000) } : {}),
    ...(kind === "edition" ? { edition: { first: view.getUint32(at), of: view.getUint32(at + 4), quantity: view.getUint16(at + 8) } } : {}),
  };
  return keepsakeReceiptProblem(receipt) ? null : receipt;
}

/**
 * The bytes a Spore cell occupies, which is the CKB it must lock (1 byte = 1 CKB): capacity (8),
 * lock (32 + 1 + args), the Spore type (32 + 1 + 32-byte id) and the molecule SporeData table
 * (16-byte header, then content type and content as Bytes, and the cluster id as BytesOpt).
 * Measured on the dev chain: a 279-byte JSON receipt under a secp256k1 lock locked 481 CKB.
 */
export function sporeOccupiedBytes(o: { lockArgsBytes: number; contentTypeBytes: number; contentBytes: number; inCluster: boolean }): number {
  const data = 16 + 4 + o.contentTypeBytes + 4 + o.contentBytes + (o.inCluster ? 4 + 32 : 0);
  return 8 + 32 + 1 + o.lockArgsBytes + 32 + 1 + 32 + data;
}

/** What a keepsake locks in shannons: its occupied bytes in CKB, plus the margin. */
export function keepsakeCapacity(lockArgsBytes: number, contentBytes: number): bigint {
  const bytes = sporeOccupiedBytes({ lockArgsBytes, contentTypeBytes: new TextEncoder().encode(KEEPSAKE_CONTENT_TYPE).length, contentBytes, inCluster: true });
  return BigInt(bytes) * SHANNONS_PER_CKB + KEEPSAKE_MARGIN_SHANNONS;
}

/**
 * What a keepsake's item hash is taken over: a short text naming the item, kept with the receipt so
 * anyone can recompute the hash. Never the file: an unlock is named by its block and file id.
 */
export function keepsakeItemDescriptor(i: { kind: KeepsakeKind; blockId: string; title: string; assetId?: string | null; validUntil?: Date; edition?: KeepsakeReceipt["edition"] }): string {
  const lines = ["tsunagu-item/1", i.kind, i.blockId, i.title.trim()];
  if (i.kind === "unlock") lines.push(`file:${i.assetId ?? ""}`);
  if (i.kind === "membership" && i.validUntil) lines.push(`until:${i.validUntil.toISOString()}`);
  if (i.kind === "edition" && i.edition) lines.push(`edition:${i.edition.first}+${i.edition.quantity}/${i.edition.of}`);
  return lines.join("\n");
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest));
}

// ---- Holder challenges ----

/** How long a holder has to sign a challenge before it expires. */
export const KEEPSAKE_CHALLENGE_TTL_MS = 5 * 60_000;
const CHALLENGE_HEAD = "Tsunagu keepsake: prove you hold it";

export interface KeepsakeChallenge {
  readonly keepsakeId: string;
  readonly sporeId: string;
  readonly nonce: string;
  readonly expiresAt: Date;
}

/** The exact text a holder's wallet signs. Every field is on its own line, so none can be smuggled. */
export function keepsakeChallengeMessage(c: KeepsakeChallenge): string {
  return [CHALLENGE_HEAD, `keepsake:${c.keepsakeId}`, `spore:${c.sporeId}`, `nonce:${c.nonce}`, `expires:${c.expiresAt.toISOString()}`].join("\n");
}

export function parseKeepsakeChallenge(message: string): KeepsakeChallenge | null {
  const lines = message.split("\n");
  if (lines.length !== 5 || lines[0] !== CHALLENGE_HEAD) return null;
  const field = (i: number, name: string, re: RegExp): string | null => {
    const line = lines[i] as string;
    const v = line.startsWith(`${name}:`) ? line.slice(name.length + 1) : null;
    return v !== null && re.test(v) ? v : null;
  };
  const keepsakeId = field(1, "keepsake", /^[0-9a-f-]{36}$/);
  const sporeId = field(2, "spore", HASH_RE);
  const nonce = field(3, "nonce", /^[A-Za-z0-9_-]{16,64}$/);
  const expires = field(4, "expires", /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  if (!keepsakeId || !sporeId || !nonce || !expires) return null;
  const expiresAt = new Date(expires);
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.toISOString() !== expires) return null;
  const parsed = { keepsakeId, sporeId, nonce, expiresAt };
  return keepsakeChallengeMessage(parsed) === message ? parsed : null;
}

/**
 * Why a signed challenge must be refused before its signature is even checked, or null. `issued` is
 * the server's own record of the challenge it handed out, looked up by the nonce.
 */
export function keepsakeChallengeProblem(message: string, issued: { keepsakeId: string; sporeId: string; message: string; expiresAt: Date; usedAt: Date | null } | null, now: Date): string | null {
  const parsed = parseKeepsakeChallenge(message);
  if (!parsed) return "That isn't a keepsake challenge from Tsunagu.";
  if (!issued || issued.message !== message) return "Tsunagu didn't ask for this signature. Start again.";
  if (issued.usedAt) return "That signature was already used. Start again.";
  if (parsed.keepsakeId !== issued.keepsakeId || parsed.sporeId !== issued.sporeId) return "That signature is for another keepsake.";
  if (now.getTime() >= issued.expiresAt.getTime()) return "That request expired. Start again.";
  return null;
}

/**
 * A keepsake is offered only when what it locks is proportionate to what was paid (ADR-174): at most
 * the price itself. A 3 CKB unlock never asks for a ~303 CKB lock; a $5 unlock (thousands of CKB)
 * does. The price is compared in CKB: RUSD and wBTC payments convert at today's rate, and without a
 * rate the keepsake is not offered (a lock that might be out of proportion is not put to a fan).
 */
export const KEEPSAKE_MAX_LOCK_TO_PRICE = 1n;

/** Each priced asset counts in units of 1e-8: shannons for CKB, 1e-8 dollar for RUSD, sats for wBTC. */
export function paidInShannons(paid: bigint, asset: "ckb" | "rusd" | "wbtc", rates: { usdPerCkb: number | null; usdPerBtc: number | null }): bigint | null {
  if (asset === "ckb") return paid;
  const usdPerCkb = rates.usdPerCkb;
  if (!usdPerCkb || !(usdPerCkb > 0)) return null;
  // Scaled integer maths: the rate as millionths, so a sub-cent CKB price keeps its precision.
  const scale = 1_000_000n;
  const ckbRate = BigInt(Math.round(usdPerCkb * Number(scale)));
  if (ckbRate <= 0n) return null;
  if (asset === "rusd") return (paid * scale) / ckbRate;
  const usdPerBtc = rates.usdPerBtc;
  if (!usdPerBtc || !(usdPerBtc > 0)) return null;
  return (paid * BigInt(Math.round(usdPerBtc * Number(scale)))) / ckbRate;
}

/** Is a keepsake that locks `lock` shannons proportionate to a payment worth `paidCkb` shannons? */
export function keepsakeProportionate(lock: bigint, paidCkb: bigint | null): boolean {
  return paidCkb !== null && lock <= paidCkb * KEEPSAKE_MAX_LOCK_TO_PRICE;
}
