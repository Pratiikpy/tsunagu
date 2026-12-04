/**
 * The bridge the WASM pocket calls into (`globalThis.tsunaguHost`). Storage goes to the durable
 * signer store; chain reads and the hub go through the app's gateway routes.
 */
import type { PocketApi } from "./runtime.js";
import type { SignerStore } from "./idb-store.js";

let lastOpening: { remote_shutdown_script?: unknown } | null = null;

/** The hub's opening context from the last channel open (its shutdown script is needed to close). */
export function takeOpeningContext(): { remote_shutdown_script?: unknown } | null {
  const ctx = lastOpening;
  lastOpening = null;
  return ctx;
}

export function installHost(api: PocketApi, store: SignerStore): void {
  const host = {
    async openChannelWithExternalFunding(token: string, requestJson: string) {
      const res = (await api.tenant("open_channel_with_external_funding", [JSON.parse(requestJson)], token)) as { opening_context?: { remote_shutdown_script?: unknown } };
      lastOpening = res?.opening_context ?? null;
      return JSON.stringify(res);
    },
    async getLiveCell(outPointJson: string) {
      return JSON.stringify(await api.ckb("get_live_cell", [JSON.parse(outPointJson), true]));
    },
    // The runtime persists the session itself after every change.
    async saveSession() {
      return true;
    },
    async ckbCall(method: string, paramsJson: string) {
      return JSON.stringify(await api.ckb(method, JSON.parse(paramsJson) as unknown[]));
    },
    storeGet: (k: string) => store.get(k),
    storeInsertIfAbsent: (k: string, v: string) => store.insertIfAbsent(k, v),
    storeCompareAndSwap: (k: string, expected: string | null, v: string) => store.compareAndSwap(k, expected, v),
    async storePut(k: string, v: string) {
      await store.put(k, v);
      return true;
    },
    async storeDelete(k: string) {
      await store.delete(k);
      return true;
    },
    async storeDump() {
      return JSON.stringify(await store.dump());
    },
  };
  (globalThis as unknown as { tsunaguHost: typeof host }).tsunaguHost = host;
}
