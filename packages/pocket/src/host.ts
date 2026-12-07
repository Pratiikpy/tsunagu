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

/**
 * The hub answers "tenant opening interrupted; retry the same request" when its internal call times
 * out (30 s) while the opening carries on: Fiber's actor owns the opening durably, and the same
 * request resumes it (fiber-lib rpc/channel.rs, v0.11.0-rc2). So that answer is retried with the
 * identical request, never with new keys (which would start a second opening).
 *
 * The app's server already resends a few times within each request (gateway), so resending here is
 * bounded by time, not only by count: on 7 Dec, with the public testnet RPC failing, the two loops
 * multiplied and a pocket sat on "Setting up your pocket" for over ten minutes with no word. Past
 * the budget the person is told plainly; trying again later resumes the same opening.
 */
export const OPENING_RESUMABLE = /retry the same request/i;
export const OPENING_RESUME_TRIES = 6;
export const OPENING_RESUME_BUDGET_MS = 150_000;
const OPENING_RESUME_WAIT_MS = 5_000;
export const OPENING_STALLED_MESSAGE = "The CKB network isn't answering right now, so your pocket couldn't be set up. Nothing was taken. Please try again in a few minutes.";

export async function openWithResume<T>(
  send: () => Promise<T>,
  wait = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  now: () => number = Date.now,
): Promise<T> {
  const start = now();
  for (let attempt = 1; ; attempt++) {
    try {
      return await send();
    } catch (e) {
      if (!OPENING_RESUMABLE.test(e instanceof Error ? e.message : String(e))) throw e;
      const outOfTime = now() - start + OPENING_RESUME_WAIT_MS >= OPENING_RESUME_BUDGET_MS;
      if (attempt >= OPENING_RESUME_TRIES || outOfTime) throw new Error(OPENING_STALLED_MESSAGE, { cause: e });
      await wait(OPENING_RESUME_WAIT_MS);
    }
  }
}

export function installHost(api: PocketApi, store: SignerStore): void {
  const host = {
    async openChannelWithExternalFunding(token: string, requestJson: string) {
      const request = JSON.parse(requestJson) as unknown;
      const res = (await openWithResume(() => api.tenant("open_channel_with_external_funding", [request], token))) as { opening_context?: { remote_shutdown_script?: unknown } };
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
