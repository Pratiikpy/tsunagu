import { kitKeyFromPrf } from "@tsunagu/pocket";

/**
 * A pocket's backup key for a passkey that has no PRF (ADR-230). Some passkey managers (an older
 * Windows Hello, some browsers) sign in fine but can't derive a secret, so the usual backup key
 * can't come from the passkey. With the person's say-so at sign-up, the key is made here instead:
 * 32 random bytes through the same HKDF, kept as a non-extractable CryptoKey in this browser's
 * IndexedDB under the passkey's id. The server still only ever sees ciphertext; the difference is
 * that the backup opens only in this browser, which the sign-up screen says plainly.
 */
const DB = "tsunagu-device-kit";
const STORE = "keys";

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = op(tx.objectStore(STORE));
    tx.oncomplete = () => { d.close(); resolve(req.result); };
    tx.onerror = () => { d.close(); reject(tx.error); };
  }));
}

/** Make and keep this browser's backup key for a passkey without PRF. */
export async function createDeviceKitKey(credentialId: string): Promise<void> {
  const key = await kitKeyFromPrf(crypto.getRandomValues(new Uint8Array(32)));
  await run("readwrite", (s) => s.put(key, credentialId));
}

/** This browser's backup key for that passkey, or null when it was never made here. */
export async function deviceKitKey(credentialId: string): Promise<CryptoKey | null> {
  if (typeof indexedDB === "undefined") return null;
  const key = await run<CryptoKey | undefined>("readonly", (s) => s.get(credentialId)).catch(() => undefined);
  return key ?? null;
}
