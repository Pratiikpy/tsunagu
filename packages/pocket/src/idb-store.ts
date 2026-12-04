/**
 * The pocket's durable signer store (T-3, LLD §6.1). Keys and values are lowercase hex, exactly
 * as the WASM signer passes them. Compare-and-swap runs inside one readwrite transaction, so it
 * is atomic against every other writer of the same database.
 */

const SIGNER = "signer";
const HEX = /^(?:[0-9a-f]{2})*$/;

export interface SignerStore {
  get(key: string): Promise<string | null>;
  insertIfAbsent(key: string, value: string): Promise<boolean>;
  compareAndSwap(key: string, expected: string | null, value: string): Promise<boolean>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Every entry, for the recovery kit (ADR-14). */
  dump(): Promise<Array<[string, string]>>;
  close(): void;
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("IndexedDB request failed"));
  });
}

function hex(name: string, value: string): string {
  if (!HEX.test(value)) {
    throw new TypeError(`${name} must be lowercase hex`);
  }
  return value;
}

export function openSignerStore(databaseName: string): Promise<SignerStore> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(databaseName, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(SIGNER);
    };
    open.onerror = () => reject(open.error ?? new Error("Could not open the pocket's storage"));
    open.onsuccess = () => resolve(wrap(open.result));
  });
}

function wrap(db: IDBDatabase): SignerStore {
  async function tx<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => Promise<T>): Promise<T> {
    const t = db.transaction(SIGNER, mode);
    const done = new Promise<void>((resolve, reject) => {
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error ?? new Error("IndexedDB transaction failed"));
      t.onabort = () => reject(t.error ?? new Error("IndexedDB transaction aborted"));
    });
    const out = await body(t.objectStore(SIGNER));
    await done;
    return out;
  }

  return {
    async get(key) {
      const v = await tx("readonly", (s) => request<unknown>(s.get(hex("key", key))));
      return typeof v === "string" ? v : null;
    },
    async insertIfAbsent(key, value) {
      return tx("readwrite", async (s) => {
        if ((await request<unknown>(s.get(hex("key", key)))) !== undefined) return false;
        await request(s.put(hex("value", value), key));
        return true;
      });
    },
    async compareAndSwap(key, expected, value) {
      return tx("readwrite", async (s) => {
        const current = await request<unknown>(s.get(hex("key", key)));
        const matches = expected === null ? current === undefined : current === hex("expected", expected);
        if (!matches) return false;
        await request(s.put(hex("value", value), key));
        return true;
      });
    },
    async put(key, value) {
      await tx("readwrite", (s) => request(s.put(hex("value", value), hex("key", key))));
    },
    async delete(key) {
      await tx("readwrite", (s) => request(s.delete(hex("key", key))));
    },
    async dump() {
      return tx("readonly", async (s) => {
        const keys = await request(s.getAllKeys());
        const values = await request<unknown[]>(s.getAll());
        return keys.map((k, i) => [String(k), String(values[i])] as [string, string]);
      });
    },
    close() {
      db.close();
    },
  };
}
