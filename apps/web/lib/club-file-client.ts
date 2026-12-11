"use client";

import { decryptFile, encryptFile, newContentKey, UNLOCK_MAX_BYTES } from "@tsunagu/core";
import { PersonError } from "./person-error";

/**
 * Files on club posts (ADR-224), in the browser. The creator's browser encrypts the file with the
 * unlock format and sends the ciphertext with its key; a member's browser fetches both while they
 * may read the post and decrypts the file itself.
 */

const b64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string): Uint8Array => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function json<T>(r: Response): Promise<T> {
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new PersonError(j.error ?? "That didn't work. Try again.");
  return j;
}

/** Encrypt a file here and upload it for a club post; returns its id, to attach when posting. */
export async function uploadClubFile(blockId: string, file: File): Promise<string> {
  if (file.size === 0) throw new PersonError("That file is empty");
  if (file.size > UNLOCK_MAX_BYTES) throw new PersonError("Files can be up to 100 MB");
  const key = newContentKey();
  const sealed = await encryptFile(new Uint8Array(await file.arrayBuffer()), key);
  const r = await fetch(`/api/clubs/${blockId}/files`, {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream", "x-member-key": b64url(key), "x-file-name": encodeURIComponent(file.name),
      "x-file-type": file.type || "application/octet-stream", "x-plain-bytes": String(file.size),
    },
    body: new Blob([new Uint8Array(sealed)]),
  });
  return (await json<{ assetId: string }>(r)).assetId;
}

/** Fetch a post's file and its key, decrypt it here, and hand back a link to save or open it. */
export async function openClubFile(blockId: string, assetId: string): Promise<{ url: string; fileName: string; mime: string }> {
  const meta = await json<{ key: string; mime: string; fileName: string }>(await fetch(`/api/clubs/${blockId}/files/${assetId}/key`));
  const r = await fetch(`/api/clubs/${blockId}/files/${assetId}`);
  if (!r.ok) await json(r);
  const plain = await decryptFile(new Uint8Array(await r.arrayBuffer()), fromB64url(meta.key));
  return { url: URL.createObjectURL(new Blob([new Uint8Array(plain)], { type: meta.mime })), fileName: meta.fileName, mime: meta.mime };
}
