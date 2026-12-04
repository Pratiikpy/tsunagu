"use client";

import { installHost, KIT_PRF_SALT, kitKeyFromPrf, openSignerStore, Pocket, type PayOutcome, type PocketApi, type WasmModule } from "@tsunagu/pocket";

export interface PocketSettings { lspNodeId: string; platformFeeBasisPoints: number; devChain: boolean }

async function call(path: string, body: unknown, token?: string): Promise<unknown> {
  const r = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as { result?: unknown; error?: string };
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return "result" in j ? j.result : j;
}

const api: PocketApi = {
  tenant: (method, params, token) => call("/api/hub/tenant", { method, params }, token),
  ckb: (method, params) => call("/api/hub/ckb", { method, params }),
  register: (request) => call("/api/pocket/register", { request }),
  async saveKit(sealed) {
    const r = await fetch("/api/pocket/kit", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(sealed) });
    if (!r.ok) throw new Error("Your backup could not be saved, so nothing was signed. Please try again.");
  },
  async uploadHashes(hashes) {
    await call("/api/pocket/hash-pool", { hashes });
  },
  async requestTerms(paymentHash) {
    const r = await fetch(`/api/pocket/requests/${paymentHash}`);
    return r.ok ? ((await r.json()) as { amount: string }) : null;
  },
  async contracts() {
    const get = async (n: string) => new Uint8Array(await (await fetch(`/api/pocket/contracts/${n}`)).arrayBuffer());
    return { fundingLock: await get("funding-lock"), commitmentLock: await get("commitment-lock") };
  },
};

/**
 * Unlock the backup key with the passkey's PRF extension. This ceremony is local only: its
 * output never leaves the browser, unlike a sign-in response, which goes to the server.
 */
export async function unlockKitKey(rpId: string): Promise<CryptoKey> {
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rpId,
      userVerification: "required",
      extensions: { prf: { eval: { first: KIT_PRF_SALT } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  const prf = (cred?.getClientExtensionResults() as { prf?: { results?: { first?: ArrayBuffer } } } | undefined)?.prf?.results?.first;
  if (!prf) throw new Error("This passkey can't protect a backup on this device. Try a different browser or device.");
  return kitKeyFromPrf(new Uint8Array(prf));
}

let wasmModule: Promise<WasmModule> | null = null;
async function loadWasm(): Promise<WasmModule> {
  wasmModule ??= (async () => {
    const url = "/pocket/tsunagu_pocket_wasm.js";
    const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as WasmModule & { default: () => Promise<unknown> };
    await mod.default();
    return mod;
  })();
  return wasmModule;
}

/** Open this device's pocket (or create one), with its durable store and host bridge installed. */
export async function getPocket(settings: PocketSettings, kitKey: CryptoKey, create: boolean): Promise<Pocket | null> {
  const [signer, meta] = await Promise.all([openSignerStore("tsunagu-pocket"), openSignerStore("tsunagu-pocket-meta")]);
  installHost(api, signer);
  const wasm = await loadWasm();
  const config = { lspNodeId: settings.lspNodeId, platformFeeBasisPoints: settings.platformFeeBasisPoints, kitKey };
  const existing = await Pocket.open(wasm, api, meta, config);
  if (existing || !create) return existing;
  return Pocket.create(wasm, api, meta, config);
}

export async function devFundingInfo(): Promise<{ fundingLockScript: unknown; walletLockScript: unknown }> {
  const r = await fetch("/api/dev/funding");
  if (!r.ok) throw new Error("Development funding is not available");
  return r.json() as Promise<{ fundingLockScript: unknown; walletLockScript: unknown }>;
}

export async function devSignFunding(unsignedFundingTx: unknown): Promise<unknown> {
  return call("/api/dev/funding", { unsigned_funding_tx: unsignedFundingTx });
}

/**
 * Fund and open the pocket's channel, then wait until it is ready to pay and receive. On the
 * development chain Fiber's fixture node funds it; on testnet the user's CKB wallet will (T-8).
 */
export async function openFunded(pocket: Pocket, settings: PocketSettings, amount: bigint, onStep: (step: string) => void): Promise<void> {
  if (!settings.devChain) throw new Error("Adding money needs your CKB wallet, which is coming next.");
  onStep("Setting up your pocket on the network…");
  const { fundingLockScript, walletLockScript } = await devFundingInfo();
  await pocket.openChannel({ fundingShannons: amount, shutdownScript: walletLockScript, fundingLockScript, sign: devSignFunding });
  onStep("Waiting for the network to confirm…");
  const ready = await pocket.settle(async () => (await pocket.channel())?.state?.state_name === "ChannelReady", 180_000);
  if (!ready) throw new Error("The network has not confirmed your pocket yet. Your money is safe; check again in a few minutes.");
  await pocket.fillHashPool(10);
}

/** Start a tip and pay it from this device's pocket. Returns the request id. */
export async function tip(pocket: Pocket, handle: string, blockId: string, price: bigint, message: string): Promise<{ id: string; paymentHash: string; status: PayOutcome }> {
  const r = await fetch("/api/payment-requests", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
    body: JSON.stringify({ handle, blockId, price: price.toString(), message }),
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; invoice?: string; paymentHash?: string; error?: string };
  if (!r.ok || !j.id || !j.invoice || !j.paymentHash) throw new Error(j.error ?? "Could not start the payment");
  const status = await pocket.pay(j.invoice, j.paymentHash, price);
  return { id: j.id, paymentHash: j.paymentHash, status };
}

export interface RequestStatus { status: string; receipt: string | null; returnsAt: string | null }

export async function requestStatus(id: string): Promise<RequestStatus> {
  const r = await fetch(`/api/payment-requests/${id}`);
  if (!r.ok) throw new Error("Could not check the payment");
  return r.json() as Promise<RequestStatus>;
}
