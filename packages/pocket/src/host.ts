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

/**
 * The hub dropped the opening while both sides were still building its funding transaction, before
 * the pocket was handed anything to sign (fnn v0.11.0-rc2: "stopped before unsigned external funding
 * tx was returned", for example when another opening holds the hub coin it picked). Nothing was
 * signed or sent, so the same request goes again as a fresh opening, a few times. An abort in any
 * later state (signatures exchanged) is never restarted here.
 */
export const OPENING_RESTARTABLE = /opening stopped: AbortFunding.*CollaboratingFundingTx/i;
export const OPENING_RESTART_TRIES = 3;
const OPENING_RESTART_WAIT_MS = 3_000;

export async function openWithResume<T>(
  send: () => Promise<T>,
  wait = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  now: () => number = Date.now,
): Promise<T> {
  const start = now();
  let resumes = 0, restarts = 0;
  for (;;) {
    try {
      return await send();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (OPENING_RESTARTABLE.test(message)) {
        if (++restarts >= OPENING_RESTART_TRIES) throw new Error(OPENING_STALLED_MESSAGE, { cause: e });
        await wait(OPENING_RESTART_WAIT_MS);
        continue;
      }
      if (!OPENING_RESUMABLE.test(message)) throw e;
      const outOfTime = now() - start + OPENING_RESUME_WAIT_MS >= OPENING_RESUME_BUDGET_MS;
      if (++resumes >= OPENING_RESUME_TRIES || outOfTime) throw new Error(OPENING_STALLED_MESSAGE, { cause: e });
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

/** Chain reads the signer's checks rest on (opening context, commitment lineage, settlement inputs, contract cells). */
const CROSS_CHECKED: ReadonlySet<string> = new Set(["get_live_cell", "get_transaction", "get_header", "get_block_by_number"]);

/** Tsunagu's chain proxy and the independent node answered differently; nothing was decided on it. */
export class ChainSourcesDisagree extends Error {
  constructor(method: string) {
    super(`Two CKB nodes answered ${method} differently, so your pocket didn't act on it. This usually clears in a minute; try again.`);
    this.name = "ChainSourcesDisagree";
  }
}

type CkbCall = (method: string, params: unknown[]) => Promise<unknown>;
type Json = { [key: string]: Json } | Json[] | string | number | boolean | null;
const field = (v: Json | undefined, ...path: string[]): Json => {
  let cur: Json | undefined = v;
  for (const k of path) cur = cur && typeof cur === "object" && !Array.isArray(cur) ? cur[k] : undefined;
  return cur ?? null;
};

/** The part of an answer both nodes must agree on: what the signer decides with, not node-local detail. */
export function chainEssence(method: string, r: unknown): string {
  const v = (r ?? null) as Json;
  if (v === null) return "null";
  if (method === "get_live_cell") return JSON.stringify([field(v, "status"), field(v, "cell", "output"), field(v, "cell", "data", "hash")]);
  if (method === "get_transaction") {
    const status = field(v, "tx_status", "status");
    if (status === "committed") return JSON.stringify([status, field(v, "tx_status", "block_hash"), field(v, "transaction", "hash")]);
    return JSON.stringify([status === "rejected" || status === "unknown" ? "absent" : "pending"]);
  }
  const hash = field(v, "hash");
  return JSON.stringify(hash ?? field(v, "header", "hash") ?? v);
}

/**
 * A chain source that cross-checks Tsunagu's read-only proxy against a public CKB node neither
 * Tsunagu nor the hub's operator runs (audit 09 P1-3), for the reads the signer's checks rest on.
 * Both are asked at once; when they disagree the read fails (ChainSourcesDisagree) instead of
 * trusting either. When the independent node can't be reached, the proxy's answer is used alone:
 * availability is kept, and that is the one case where the pocket trusts Tsunagu's chain proxy.
 */
export function crossCheckedCkb(primary: CkbCall, independentRpcUrl: string | null, fetchImpl: typeof fetch = (...a) => fetch(...a)): CkbCall {
  if (!independentRpcUrl) return primary;
  const independent: CkbCall = async (method, params) => {
    const res = await fetchImpl(independentRpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const body = (await res.json()) as { result?: unknown; error?: unknown };
    if (body.error !== undefined || !res.ok) throw new Error(`${method}: independent node error`);
    return body.result ?? null;
  };
  return async (method, params) => {
    if (!CROSS_CHECKED.has(method)) return primary(method, params);
    const [ours, theirs] = await Promise.all([primary(method, params), independent(method, params).then((r) => ({ r }), () => null)]);
    if (theirs === null) return ours;
    if (chainEssence(method, ours) !== chainEssence(method, theirs.r)) throw new ChainSourcesDisagree(method);
    return ours;
  };
}
