"use client";

import { decryptFile, encryptFile, newContentKey, UNLOCK_MAX_BYTES, unlockKeyFromSecret, unwrapForCreator, unwrapKey, wrapForCreator, wrapKey } from "@tsunagu/core";
import type { Pocket } from "@tsunagu/pocket";
import { payRequest } from "./pocket-client";
import { PersonError } from "./person-error";

/**
 * Unlocks on the device (LLD §6.5). The creator's browser encrypts the file and seals its key; the
 * fan's browser opens it with the secret their payment revealed. The server only relays ciphertext
 * and sealed keys.
 */

async function json<T>(r: Response): Promise<T> {
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new PersonError(j.error ?? "That didn't work. Try again.");
  return j;
}

/** Encrypt a file here and upload only the ciphertext, with the key sealed for the creator. */
export async function uploadUnlockFile(blockId: string, file: File, kitKey: CryptoKey): Promise<{ assetId: string; version: string | null }> {
  if (file.size > UNLOCK_MAX_BYTES) throw new PersonError("Files can be up to 100 MB");
  const contentKey = newContentKey();
  const sealed = await encryptFile(new Uint8Array(await file.arrayBuffer()), contentKey);
  const creatorWrap = await wrapForCreator(kitKey, contentKey);
  const r = await fetch(`/api/unlocks/${blockId}/asset`, {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream", "x-creator-wrap": creatorWrap, "x-file-name": encodeURIComponent(file.name),
      "x-file-type": file.type || "application/octet-stream", "x-plain-bytes": String(file.size),
    },
    body: new Blob([new Uint8Array(sealed)]),
  });
  const j = await json<{ assetId: string; version?: string | null }>(r);
  return { assetId: j.assetId, version: j.version ?? null };
}

/**
 * Seal every unlock's key to every unused pooled hash that lacks it, so fans can buy while the
 * creator is away. Runs whenever her pocket is open; returns how many keys it sealed.
 */
export async function sealUnlockKeys(pocket: Pocket, kitKey: CryptoKey, role: "main" | "helper" = "main"): Promise<number> {
  const tag = { "x-pocket-role": role };
  const need = await json<{ assets: Array<{ id: string; creatorWrap: string | null }>; pool: Array<{ hash: string; missing: string[] }> }>(await fetch("/api/unlocks/wraps", { headers: tag }));
  if (need.pool.length === 0) return 0;
  const keys = new Map<string, Uint8Array>();
  for (const a of need.assets) if (a.creatorWrap) keys.set(a.id, await unwrapForCreator(kitKey, a.creatorWrap));
  const wraps: Array<{ hash: string; assetId: string; wrap: string }> = [];
  for (const p of need.pool) {
    const secret = pocket.secretForPooledHash(p.hash);
    if (!secret) continue;
    for (const assetId of p.missing) {
      const key = keys.get(assetId);
      if (key) wraps.push({ hash: p.hash, assetId, wrap: await wrapKey(await unlockKeyFromSecret(secret, p.hash, assetId), key) });
    }
  }
  if (wraps.length === 0) return 0;
  return (await json<{ stored: number }>(await fetch("/api/unlocks/wraps", { method: "POST", headers: { "content-type": "application/json", ...tag }, body: JSON.stringify({ wraps }) }))).stored;
}

/** Buy an unlock from this device's pocket. Returns the payment's outcome. */
export async function buyUnlock(pocket: Pocket, blockId: string): Promise<{ id: string; paymentHash: string; status: string }> {
  const r = await fetch(`/api/unlocks/${blockId}/buy`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: "{}" });
  const j = await json<{ id: string; invoice: string; paymentHash: string; price: string; payAsset?: string }>(r);
  const status = await payRequest(pocket, j);
  return { id: j.id, paymentHash: j.paymentHash, status };
}

/**
 * Open an unlock bought with Lightning (PLAN 10.1): the paid checkout carries the payment's secret
 * (the fan's Lightning wallet holds it too) and the content key sealed to it, so the file opens in
 * this browser with no pocket. The secret also proves the payment when the file is fetched.
 */
export async function openLightningUnlock(paymentHash: string, u: { secret: string; wrap: string; assetId: string; mime: string; fileName: string }): Promise<{ url: string; mime: string; fileName: string }> {
  const contentKey = await unwrapKey(await unlockKeyFromSecret(u.secret, paymentHash, u.assetId), u.wrap);
  rememberKey(u.assetId, contentKey);
  const file = await fetch(`/api/unlocks/asset/${u.assetId}`, { headers: { "x-payment-secret": u.secret } });
  if (!file.ok) throw new PersonError("The file couldn't be fetched. Try again.");
  const plain = await decryptFile(new Uint8Array(await file.arrayBuffer()), contentKey);
  return { url: URL.createObjectURL(new Blob([new Uint8Array(plain)], { type: u.mime })), mime: u.mime, fileName: u.fileName };
}

const STORE = "tsunagu-unlock:";
const LN_STORE = "tsunagu-ln-unlock:";

/** What this browser keeps of an unlock bought with Lightning, so it reopens after a reload. */
export interface LightningPurchase {
  paymentHash: string;
  unlock: { secret: string; wrap: string; assetId: string; mime: string; fileName: string };
  receipt: string | null;
}

/**
 * Keep a Lightning purchase in this browser (PLAN 10.1, QA area I F1). The fan has no account and
 * no pocket, so the browser is where the purchase lives: the payment's secret here is the same one
 * their Lightning wallet already holds, and it only opens this one file.
 */
export function rememberLightningPurchase(blockId: string, p: LightningPurchase): boolean {
  try { localStorage.setItem(LN_STORE + blockId, JSON.stringify(p)); return true; } catch { return false; }
}

export function rememberedLightningPurchase(blockId: string): LightningPurchase | null {
  try {
    const v = localStorage.getItem(LN_STORE + blockId);
    if (!v) return null;
    const p = JSON.parse(v) as Partial<LightningPurchase>;
    const u = p.unlock;
    if (typeof p.paymentHash !== "string" || !u || typeof u.secret !== "string" || typeof u.wrap !== "string" || typeof u.assetId !== "string") return null;
    return { paymentHash: p.paymentHash, unlock: u as LightningPurchase["unlock"], receipt: typeof p.receipt === "string" ? p.receipt : null };
  } catch { return null; }
}

function rememberKey(assetId: string, key: Uint8Array): void {
  try { localStorage.setItem(STORE + assetId, btoa(String.fromCharCode(...key))); } catch { /* private mode: reopening asks the pocket again */ }
}

function rememberedKey(assetId: string): Uint8Array | null {
  try {
    const v = localStorage.getItem(STORE + assetId);
    return v ? Uint8Array.from(atob(v), (c) => c.charCodeAt(0)) : null;
  } catch { return null; }
}

/**
 * Open a bought unlock: the content key comes from this device's memory, or is recovered from the
 * sealed key plus the payment's secret, which the pocket reads from its own payment record.
 */
export async function openUnlock(blockId: string, pocket: () => Promise<Pocket | null>, purchase?: { id: string; paymentHash: string }): Promise<{ url: string; mime: string; fileName: string }> {
  // Just paid: the pocket's own record has the secret, which proves the payment to the server, so
  // opening needs no wait for the hub's record of it (the audit saw "Opening…" for over 30 s).
  let secret: string | null = null;
  if (purchase) {
    const p = await pocket();
    secret = p ? await p.paymentSecret(purchase.paymentHash) : null;
  }
  const proof: Record<string, string> = secret ? { "x-payment-secret": secret } : {};
  const k = await json<{ assetId: string; paymentHash: string; wrap: string; mime: string; fileName: string }>(await fetch(`/api/unlocks/${blockId}/key${purchase ? `?request=${purchase.id}` : ""}`, { headers: proof }));
  let contentKey = rememberedKey(k.assetId);
  if (!contentKey) {
    if (!secret) {
      const p = await pocket();
      secret = p ? await p.paymentSecret(k.paymentHash) : null;
    }
    if (!secret) throw new PersonError("Open your pocket on the device you paid with to open this.");
    contentKey = await unwrapKey(await unlockKeyFromSecret(secret, k.paymentHash, k.assetId), k.wrap);
    rememberKey(k.assetId, contentKey);
  }
  const file = await fetch(`/api/unlocks/asset/${k.assetId}`, { headers: proof });
  if (!file.ok) throw new PersonError("The file couldn't be fetched. Try again.");
  const plain = await decryptFile(new Uint8Array(await file.arrayBuffer()), contentKey);
  return { url: URL.createObjectURL(new Blob([new Uint8Array(plain)], { type: k.mime })), mime: k.mime, fileName: k.fileName };
}
