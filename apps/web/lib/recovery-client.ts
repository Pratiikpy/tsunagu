"use client";

import { RecoveryPocket, type RecoveryApi, type RecoveryWasm, type SealedKit } from "@tsunagu/pocket";
import { loadWasm, stepUpHeader, type PocketSettings } from "./pocket-client";
import { PersonError } from "./person-error";

/** What became of the pocket this device holds (see GET /api/pocket/recover). */
export type DevicePocketStanding = "active" | "recovering" | "recovered" | "closed" | "unknown";

/**
 * Whether this account has a working pocket elsewhere, and whether a recovery is already running;
 * given this device's pocket (its tenant id), also what became of that pocket.
 */
export async function recoveryStatus(tenantId?: string): Promise<{ active: boolean; recovering: boolean; device?: DevicePocketStanding }> {
  const r = await fetch(`/api/pocket/recover${tenantId ? `?tenant=${encodeURIComponent(tenantId)}` : ""}`, { cache: "no-store" });
  if (!r.ok) return { active: false, recovering: false };
  return (await r.json()) as { active: boolean; recovering: boolean; device?: DevicePocketStanding };
}

async function json<T>(r: Response, fallback: string): Promise<T> {
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new PersonError(j.error ?? fallback);
  return j;
}

function recoveryApi(): RecoveryApi {
  const post = (path: string, body: unknown, token?: string, extra: Record<string, string> = {}) => fetch(path, {
    method: "POST", headers: { "content-type": "application/json", "x-pocket-role": "main", ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
    body: JSON.stringify(body),
  });
  return {
    tenant: async (method, params, token) => (await json<{ result: unknown }>(await post("/api/hub/tenant", { method, params }, token), "The hub didn't answer")).result,
    ckb: async (method, params) => (await json<{ result: unknown }>(await post("/api/hub/ckb", { method, params }), "The network didn't answer")).result,
    kit: async () => json<SealedKit>(await fetch("/api/pocket/recover/kit", { cache: "no-store" }), "Your backup couldn't be found"),
    async contracts() {
      const get = async (n: string) => {
        const r = await fetch(`/api/pocket/contracts/${n}`);
        if (!r.ok) throw new PersonError("Recovery isn't available on this network yet.");
        return new Uint8Array(await r.arrayBuffer());
      };
      const [auth, fundingLock, commitmentLock] = await Promise.all([get("auth"), get("funding-lock"), get("commitment-lock")]);
      return { auth, fundingLock, commitmentLock };
    },
    // Starting needs the passkey check the backup was just opened with (the page's step-up grant).
    start: async (request) => json(await post("/api/pocket/recover", request, undefined, stepUpHeader()), "The recovery couldn't start"),
    sendTransaction: async (tx) => (await json<{ result: string }>(await post("/api/hub/send-transaction", { tx }), "The network didn't take it")).result,
    async finish(channelId) {
      const r = await post("/api/pocket/recover/done", { channelId });
      const j = (r.ok ? await r.json().catch(() => ({})) : {}) as { closed?: boolean; arrived?: string | null; short?: boolean };
      return { closed: j.closed === true, arrived: typeof j.arrived === "string" && /^\d+$/.test(j.arrived) ? BigInt(j.arrived) : null, short: j.short === true };
    },
  };
}

/** Open the backup with the passkey's key and start (or resume) bringing the money back. */
export async function beginRecovery(settings: PocketSettings, kitKey: CryptoKey): Promise<RecoveryPocket> {
  const wasm = (await loadWasm()) as unknown as RecoveryWasm;
  return RecoveryPocket.begin(wasm, recoveryApi(), kitKey, settings.lspNodeId, settings.network === "dev" ? "dev" : "testnet");
}

/** How long the network holds a force-closed pocket's money before it can be claimed. */
export function safetyWait(settings: PocketSettings): string {
  return settings.network === "dev" ? "a few minutes" : "about 4 hours";
}
