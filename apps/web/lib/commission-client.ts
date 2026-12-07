"use client";

import { decryptFile, encryptFile, newContentKey, UNLOCK_MAX_BYTES, unlockKeyFromSecret, unwrapForCreator, unwrapKey, wrapForCreator, wrapKey } from "@tsunagu/core";
import type { Pocket } from "@tsunagu/pocket";
import { PersonError } from "./person-error";

/**
 * A commission's file, end to end encrypted (the unlock design, LLD §6.5). The creator's device
 * encrypts it; Tsunagu stores only ciphertext and a copy of the key sealed under the creator's own
 * key. The asker's copy of the key is wrapped under their hold secret, which their pocket learns
 * when their payment succeeds, so the piece opens for them only once it is paid.
 */
async function json<T>(r: Response): Promise<T> {
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new PersonError(j.error ?? "That didn't work. Try again.");
  return j;
}

/** Encrypt and upload the piece; returns its asset id and content key (kept in memory). */
export async function uploadDelivery(askId: string, file: File, kitKey: CryptoKey): Promise<{ assetId: string; contentKey: Uint8Array }> {
  if (file.size > UNLOCK_MAX_BYTES) throw new PersonError("Files can be up to 100 MB");
  if (file.size === 0) throw new PersonError("That file is empty");
  const contentKey = newContentKey();
  const sealed = await encryptFile(new Uint8Array(await file.arrayBuffer()), contentKey);
  const r = await fetch(`/api/asks/${askId}/delivery`, {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream", "x-creator-wrap": await wrapForCreator(kitKey, contentKey), "x-file-name": encodeURIComponent(file.name),
      "x-file-type": file.type || "application/octet-stream", "x-plain-bytes": String(file.size),
    },
    body: new Blob([new Uint8Array(sealed)]),
  });
  return { assetId: (await json<{ assetId: string }>(r)).assetId, contentKey };
}

/** The creator's own copy of an uploaded piece's key (after a reload, say). */
export function creatorContentKey(kitKey: CryptoKey, creatorWrap: string): Promise<Uint8Array> {
  return unwrapForCreator(kitKey, creatorWrap);
}

/** Wrap the key for the asker under their hold secret; called by the pocket just before it collects. */
export async function wrapForAsker(askId: string, assetId: string, contentKey: Uint8Array, paymentHash: string, secret: string): Promise<void> {
  const wrap = await wrapKey(await unlockKeyFromSecret(secret, paymentHash, assetId), contentKey);
  await json(await fetch(`/api/asks/${askId}/delivery-key`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wrap }) }));
}

/** The asker opens the paid piece: their secret from the paid payment unwraps the key. */
export async function openDelivery(
  askId: string, d: { assetId: string; mime: string; fileName: string }, paymentHash: string, wrap: string, pocket: () => Promise<Pocket | null>,
): Promise<{ url: string; fileName: string }> {
  const p = await pocket();
  const secret = p ? await p.paymentSecret(paymentHash) : null;
  if (!secret) throw new PersonError("Open your pocket on the device you paid with to open this.");
  const contentKey = await unwrapKey(await unlockKeyFromSecret(secret, paymentHash, d.assetId), wrap);
  const file = await fetch(`/api/asks/${askId}/delivery`);
  if (!file.ok) throw new PersonError("The file couldn't be fetched. Try again.");
  const plain = await decryptFile(new Uint8Array(await file.arrayBuffer()), contentKey);
  return { url: URL.createObjectURL(new Blob([new Uint8Array(plain)], { type: d.mime })), fileName: d.fileName };
}
