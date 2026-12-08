"use client";

import { decryptFile, encryptFile, newContentKey, unlockKeyFromSecret, unwrapKey, wrapForCreator } from "@tsunagu/core";
import type { Pocket } from "@tsunagu/pocket";
import { payRequest } from "./pocket-client";
import { PersonError } from "./person-error";

async function json<T>(r: Response): Promise<T> {
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new PersonError(j.error ?? "That didn't work. Try again.");
  return j;
}

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (t: string) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Read a media file's length the way a player will: from its own metadata. */
function mediaDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const el = document.createElement(file.type.startsWith("video/") ? "video" : "audio");
    const url = URL.createObjectURL(file);
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      if (Number.isFinite(el.duration) && el.duration > 0) resolve(Math.round(el.duration * 1000));
      else reject(new Error(`${file.name} has no playable length`));
    };
    el.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`${file.name} isn't an audio or video file this browser can play`)); };
    el.src = url;
  });
}

/** Encrypt a chapter here and upload only ciphertext; a free first chapter also sends its key. */
export async function uploadChapter(blockId: string, file: File, title: string, kitKey: CryptoKey, free: boolean): Promise<{ version: string | null }> {
  const durationMs = await mediaDuration(file);
  const key = newContentKey();
  const sealed = await encryptFile(new Uint8Array(await file.arrayBuffer()), key);
  const j = await json<{ version?: string | null }>(await fetch(`/api/metered/${blockId}/chapters`, {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream", "x-creator-wrap": await wrapForCreator(kitKey, key), "x-chapter-title": encodeURIComponent(title),
      "x-file-type": file.type, "x-plain-bytes": String(file.size), "x-duration-ms": String(durationMs), ...(free ? { "x-free-key": b64url(key) } : {}),
    },
    body: new Blob([new Uint8Array(sealed)]),
  }));
  return { version: j.version ?? null };
}

/** Pay for one chapter from this pocket. */
export async function buyChapter(pocket: Pocket, blockId: string, index: number): Promise<{ status: string; paymentHash: string }> {
  const j = await json<{ invoice: string; paymentHash: string; price: string; payAsset?: string }>(await fetch(`/api/metered/${blockId}/chapters/${index}/buy`, {
    method: "POST", headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: "{}",
  }));
  return { status: await payRequest(pocket, j), paymentHash: j.paymentHash };
}

/** Open a chapter into a playable URL: the free one with its open key, a paid one with the payment's secret. */
export async function openChapter(blockId: string, index: number, pocket: Pocket | null, justBought?: string): Promise<string> {
  // Just bought: the pocket's own record has the secret, which proves the payment, so the chapter
  // opens without waiting for the hub's record of it.
  let secret: string | null = justBought && pocket ? await pocket.paymentSecret(justBought) : null;
  const proof: Record<string, string> = secret ? { "x-payment-secret": secret } : {};
  const k = await json<{ assetId: string; mime: string; free: boolean; key?: string; paymentHash?: string; wrap?: string }>(await fetch(`/api/metered/${blockId}/chapters/${index}/key`, { headers: proof }));
  let key: Uint8Array;
  if (k.free && k.key) key = fromB64url(k.key);
  else {
    if (!secret && pocket && k.paymentHash) secret = await pocket.paymentSecret(k.paymentHash);
    if (!secret || !k.wrap || !k.paymentHash) throw new PersonError("Open your pocket on the device you paid with to play this.");
    key = await unwrapKey(await unlockKeyFromSecret(secret, k.paymentHash, k.assetId), k.wrap);
  }
  const file = await fetch(`/api/unlocks/asset/${k.assetId}`, { headers: proof });
  if (!file.ok) throw new PersonError("The chapter couldn't be fetched. Try again.");
  return URL.createObjectURL(new Blob([new Uint8Array(await decryptFile(new Uint8Array(await file.arrayBuffer()), key))], { type: k.mime }));
}
