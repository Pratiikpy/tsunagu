/**
 * A pocket driven against Fiber's local dev chain, for the live tests: the real WASM signer, the
 * real hub (node 2) with a real tenant token, the real CKB node, and Fiber's fixture node (node 1)
 * standing in for the user's wallet, exactly as the web app's dev routes use it. Nothing is mocked.
 *
 * Reads the dev-only settings from apps/web/.env.local (fixture credentials, not secrets).
 */
import "fake-indexeddb/auto";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { installHost } from "../../src/host.js";
import { openSignerStore } from "../../src/idb-store.js";
import { kitKeyFromPrf, openKit, type SealedKit } from "../../src/kit.js";
import type { PocketApi, RequestTerms, WasmModule } from "../../src/runtime.js";
import type { RecoveryApi, RecoveryStart, RecoveryWasm } from "../../src/recovery.js";
import type { Script } from "../../src/assets.js";

const ROOT = resolve(__dirname, "../../../..");

export function devEnv(): Record<string, string> {
  const text = readFileSync(resolve(ROOT, "apps/web/.env.local"), "utf8");
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) env[m[1] as string] = m[2] as string;
  }
  return env;
}

export const env = process.env.TSUNAGU_LIVE_DEV ? devEnv() : ({} as Record<string, string>);

async function rpc(url: string, method: string, params: unknown[], token?: string): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}

export const ckb = (method: string, params: unknown[]) => rpc(env.CKB_RPC_URL as string, method, params);
export const hub = (method: string, params: unknown[], token: string) => rpc(env.HUB_RPC_URL as string, method, params, token);
export const operator = (method: string, params: unknown[]) => rpc(env.HUB_RPC_URL as string, method, params, env.LSP_OPERATOR_TOKEN);
const fixture = (method: string, params: unknown[]) => rpc(env.DEV_FIXTURE_RPC_URL as string, method, params);

const contract = (name: string) => new Uint8Array(readFileSync(resolve(ROOT, "apps/web", env.CONTRACTS_DIR ?? ".dev-contracts", name)));

/** The WASM build under test: TSUNAGU_WASM_DIR, else the latest build (packages/pocket/pkg). */
export async function loadWasm(): Promise<WasmModule & RecoveryWasm> {
  const dir = process.env.TSUNAGU_WASM_DIR ?? resolve(ROOT, "packages/pocket/pkg");
  const mod = (await import(pathToFileURL(resolve(dir, "tsunagu_pocket_wasm.js")).href)) as WasmModule & RecoveryWasm & { default: (init: { module_or_path: BufferSource }) => Promise<unknown> };
  await mod.default({ module_or_path: readFileSync(resolve(dir, "tsunagu_pocket_wasm_bg.wasm")) });
  return mod;
}

/** A keyless secp256k1 lock standing in for the user's own wallet address (as the dev route does). */
export function walletLock(tag: string): Script {
  const args = `0x${createHash("sha256").update(`tsunagu-live-test:${tag}`).digest("hex").slice(0, 40)}`;
  return { code_hash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8", hash_type: "type", args };
}

export async function fixtureLock(): Promise<Script> {
  return ((await fixture("node_info", [])) as { default_funding_lock_script: Script }).default_funding_lock_script;
}

/** The fixture node signs a funding transaction with its published test key. */
export async function fixtureSign(unsignedTx: unknown): Promise<{ signed_funding_tx: unknown }> {
  return (await fixture("sign_external_funding_tx", [{ unsigned_funding_tx: unsignedTx, private_key: env.DEV_FIXTURE_FUNDING_KEY }])) as { signed_funding_tx: unknown };
}

export async function waitCommitted(txHash: string, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = (await ckb("get_transaction", [txHash])) as { tx_status: { status: string } } | null;
    if (r?.tx_status.status === "committed") return;
    if (r?.tx_status.status === "rejected") throw new Error(`transaction ${txHash} was rejected`);
    await new Promise((res) => setTimeout(res, 1000));
  }
  throw new Error(`transaction ${txHash} not committed in time`);
}

/** Send plain CKB from the fixture's wallet to `lock` (the pocket's fee reserve), as a user's wallet would. */
export async function fixturePay(lock: Script, shannons: bigint): Promise<string> {
  const from = await fixtureLock();
  const cells = (await ckb("get_cells", [{ script: from, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"], output_data_len_range: ["0x0", "0x1"] } }, "desc", "0x20"])) as { objects: Array<{ out_point: unknown; output: { capacity: string } }> };
  const input = cells.objects.find((c) => BigInt(c.output.capacity) >= shannons + 200n * 100_000_000n);
  if (!input) throw new Error("the fixture has no cell large enough");
  const genesis = (await ckb("get_block_by_number", ["0x0"])) as { transactions: Array<{ hash: string }> };
  const fee = 2_000n;
  const tx = {
    version: "0x0",
    cell_deps: [{ out_point: { tx_hash: genesis.transactions[1]?.hash, index: "0x0" }, dep_type: "dep_group" }],
    header_deps: [],
    inputs: [{ previous_output: input.out_point, since: "0x0" }],
    outputs: [
      { capacity: `0x${shannons.toString(16)}`, lock, type: null },
      { capacity: `0x${(BigInt(input.output.capacity) - shannons - fee).toString(16)}`, lock: from, type: null },
    ],
    outputs_data: ["0x", "0x"],
    witnesses: ["0x"],
  };
  const signed = await fixtureSign(tx);
  const hash = (await ckb("send_transaction", [signed.signed_funding_tx, "passthrough"])) as string;
  await waitCommitted(hash);
  return hash;
}

/** The server routes the pocket needs, in memory: what the web app's API does, minus the database. */
export function memoryApi(): PocketApi & { kits: SealedKit[]; terms: Map<string, RequestTerms>; sent: unknown[] } {
  const pool = new Set<string>();
  const kits: SealedKit[] = [];
  const terms = new Map<string, RequestTerms>();
  const sent: unknown[] = [];
  return {
    kits, terms, sent,
    tenant: (method, params, token) => hub(method, params, token),
    ckb: (method, params) => ckb(method, params),
    register: (request) => operator("lsp_register_tenant", [request]),
    async saveKit(sealed) { kits.push(sealed); },
    async contracts() { return { fundingLock: contract("funding-lock"), commitmentLock: contract("commitment-lock"), auth: contract("auth") }; },
    async uploadHashes(hashes) { for (const h of hashes) pool.add(h); },
    async unusedHashes() { return pool.size; },
    async requestTerms(hash) { return terms.get(hash) ?? null; },
    async sendTransaction(tx) {
      sent.push(tx);
      const hash = (await ckb("send_transaction", [tx, "passthrough"])) as string;
      await waitCommitted(hash);
      return hash;
    },
  };
}

export async function freshStores(tag: string) {
  const id = `${tag}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const [signer, meta] = await Promise.all([openSignerStore(`live-${id}`), openSignerStore(`live-${id}-meta`)]);
  return { signer, meta };
}

export async function kitKey(): Promise<CryptoKey> {
  return kitKeyFromPrf(webcrypto.getRandomValues(new Uint8Array(32)));
}

export { installHost, openKit };

/**
 * The server side of a recovery, as apps/web's /api/pocket/recover would do it for every channel:
 * re-register, record each channel's balance and the destination's holding, force-close each.
 */
export function recoveryApi(api: ReturnType<typeof memoryApi>, baselines: (c: { channelId: string; destination: Script; udtTypeScript: Script | null }) => Promise<{ balance: bigint; baseline: bigint }>): RecoveryApi & { closed: Set<string> } {
  const closed = new Set<string>();
  let recorded: RecoveryStart | null = null;
  return {
    closed,
    tenant: api.tenant,
    ckb: api.ckb,
    async kit() {
      const last = api.kits.at(-1);
      if (!last) throw new Error("no kit saved");
      return last;
    },
    async contracts() { return { auth: contract("auth"), fundingLock: contract("funding-lock"), commitmentLock: contract("commitment-lock") }; },
    async start(request) {
      const registration = await operator("lsp_register_tenant", [request.registration]);
      if (!recorded) {
        const channels = [];
        for (const c of request.channels) {
          const b = await baselines(c);
          channels.push({ channelId: c.channelId, balance: b.balance.toString(), baseline: b.baseline.toString() });
        }
        recorded = { registration, balance: channels[0]?.balance ?? "0", baseline: channels[0]?.baseline ?? "0", closedAt: Date.now(), held: "0", heldUntil: 0, channels };
        for (const c of request.channels) await operator("shutdown_channel", [{ channel_id: c.channelId, force: true }]);
      }
      return { ...recorded, registration };
    },
    async finish(channelId) {
      closed.add(channelId);
      return true;
    },
    sendTransaction: api.sendTransaction,
  };
}
