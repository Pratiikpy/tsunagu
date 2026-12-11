/* eslint-disable no-console -- a live testnet run reports each step as it goes; it is skipped in the normal run. */
/**
 * Live, on the public CKB testnet (TSUNAGU_LIVE_TESTNET=<path to the testnet settings file>),
 * audit 09 P2-3: a payment that crosses a Fiber node Tsunagu does not run. A pocket (the real WASM
 * signer, a real tenant on Tsunagu's testnet hub) is paid by an outside Fiber node over
 *
 *   outside node -> bottle (Fiber's public testnet node) -> Tsunagu's hub -> the pocket
 *
 * with the outside node's direct channel to the hub switched off for the payment, so the route has
 * to go through bottle. Needs: the hub's public channel to bottle, the outside node's public channel
 * to bottle (research/public-network-proof.md), and a QA wallet key with testnet CKB to fill the
 * pocket. Records every id and hash it uses.
 */
import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "vitest";
import { ccc } from "@ckb-ccc/core";
import { JsonRpcTransformers, type JsonRpcTransaction } from "@ckb-ccc/core/advanced";
import { Pocket, type PocketApi, type WasmModule } from "../../src/runtime.js";
import { installHost } from "../../src/host.js";
import { openSignerStore } from "../../src/idb-store.js";
import { kitKeyFromPrf } from "../../src/kit.js";
import type { Script } from "../../src/assets.js";

const SETTINGS = process.env.TSUNAGU_LIVE_TESTNET;
const OUTSIDE_RPC = process.env.OUTSIDE_NODE_RPC ?? "http://127.0.0.1:28237";
const BOTTLE = "02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71";
const ROOT = resolve(__dirname, "../../../..");
const env: Record<string, string> = SETTINGS
  ? Object.fromEntries(readFileSync(SETTINGS, "utf8").split(/\r?\n/).map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l)).filter((m): m is RegExpExecArray => !!m).map((m) => [m[1] as string, m[2] as string]))
  : {};

async function rpc(url: string, method: string, params: unknown[], token?: string): Promise<unknown> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(150_000) });
  const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}
const ckb = (m: string, p: unknown[]) => rpc(env.CKB_RPC_URL as string, m, p);
const outside = (m: string, p: unknown[]) => rpc(OUTSIDE_RPC, m, p);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function loadWasm(): Promise<WasmModule> {
  const dir = process.env.TSUNAGU_WASM_DIR ?? resolve(ROOT, "packages/pocket/pkg");
  const mod = (await import(pathToFileURL(resolve(dir, "tsunagu_pocket_wasm.js")).href)) as WasmModule & { default: (init: { module_or_path: BufferSource }) => Promise<unknown> };
  await mod.default({ module_or_path: readFileSync(resolve(dir, "tsunagu_pocket_wasm_bg.wasm")) });
  return mod;
}

/** A QA wallet signs the hub's funding transaction, as a browser wallet would (apps/web lib/wallet.ts). */
function qaWallet() {
  const key = (env.QA_WALLET_KEYS ?? "").split(/[,\s]+/).filter(Boolean)[Number(process.env.QA_WALLET_INDEX ?? "9")];
  if (!key) throw new Error("no QA wallet key");
  const client = new ccc.ClientPublicTestnet({ url: env.CKB_RPC_URL });
  const signer = new ccc.SignerCkbPrivateKey(client, key);
  return {
    signer,
    async lock(): Promise<Script> { return JsonRpcTransformers.scriptFrom((await signer.getRecommendedAddressObj()).script) as Script; },
    async sign(unsigned: unknown): Promise<{ signed_funding_tx: unknown }> {
      const original = unsigned as JsonRpcTransaction;
      const signed = await signer.signOnlyTransaction(JsonRpcTransformers.transactionTo(original));
      return { signed_funding_tx: { ...original, witnesses: signed.witnesses.map((w) => ccc.hexFrom(w)) } };
    },
  };
}

describe.skipIf(!SETTINGS)("a payment across Fiber's public testnet node (live)", () => {
  test("outside node -> bottle -> Tsunagu's hub -> a pocket", async () => {
    const wasm = await loadWasm();
    const hubUrl = env.HUB_RPC_URL as string;
    const api: PocketApi = {
      tenant: (method, params, token) => rpc(hubUrl, method, params, token),
      ckb,
      register: (request) => rpc(hubUrl, "lsp_register_tenant", [request], env.LSP_OPERATOR_TOKEN),
      saveKit: async () => undefined,
      contracts: async () => { throw new Error("testnet pins its contracts"); },
      uploadHashes: async () => undefined,
      unusedHashes: async () => 1_000,
      requestTerms: async () => null,
    };
    const id = `pub-${Date.now()}`;
    const [signer, meta] = await Promise.all([openSignerStore(id), openSignerStore(`${id}-meta`)]);
    installHost(api, signer);
    const pocket = await Pocket.create(wasm, api, meta, { lspNodeId: env.LSP_NODE_ID as string, platformFeeBasisPoints: 100, chain: "testnet", kitKey: await kitKeyFromPrf(webcrypto.getRandomValues(new Uint8Array(32))) });
    const tenant = (await rpc(hubUrl, "lsp_ensure_tenant", [{ tenant_id: pocket.tenantId }], env.LSP_OPERATOR_TOKEN)) as { invoice_pubkey: string };
    console.log(`pocket tenant ${pocket.tenantId} node key ${tenant.invoice_pubkey}`);
    const wallet = qaWallet();
    const lock = await wallet.lock();
    await pocket.openChannel({ fundingShannons: 200n * 100_000_000n, shutdownScript: lock, fundingLockScript: lock, sign: (tx) => wallet.sign(tx) });
    expect(await pocket.settle(async () => (await pocket.channel())?.state?.state_name === "ChannelReady", 20 * 60_000)).toBe(true);
    const ch = (await pocket.channel()) as unknown as { channel_id: string; channel_outpoint: string };
    console.log(`pocket channel ${ch.channel_id} funding ${ch.channel_outpoint}`);

    // The pocket asks for 10 CKB; the outside node pays with its direct channel to the hub switched off.
    const { invoice, paymentHash } = await pocket.request(10n * 100_000_000n, "public network proof");
    console.log(`invoice ${paymentHash}`);
    let stop = false;
    const serving = pocket.serve(() => stop);
    type Ch = { channel_id: string; pubkey: string; local_balance: string; state: { state_name: string } };
    const outsideChannels = async () => ((await outside("list_channels", [{}])) as { channels: Ch[] }).channels;
    const channels = await outsideChannels();
    const direct = channels.filter((c) => c.pubkey === env.LSP_NODE_ID && c.state.state_name === "ChannelReady");
    const viaBottle = channels.find((c) => c.pubkey === BOTTLE && c.state.state_name === "ChannelReady");
    expect(viaBottle).toBeTruthy();
    const local = (all: Ch[], id: string) => BigInt(all.find((c) => c.channel_id === id)?.local_balance ?? "0x0");
    for (const c of direct) await outside("update_channel", [{ channel_id: c.channel_id, enabled: false }]);
    try {
      const sent = (await outside("send_payment", [{ invoice, max_fee_amount: `0x${(1n * 100_000_000n).toString(16)}` }])) as { payment_hash: string };
      let status = "Created";
      let payment: { status: string; routers?: unknown; fee?: string; failed_error?: string } = { status };
      for (let i = 0; i < 120 && status !== "Success" && status !== "Failed"; i++) {
        const inv = (await api.tenant("get_invoice", [{ payment_hash: paymentHash }], pocket["token"]())) as { status?: string };
        if (inv.status === "Received") await pocket.collect(paymentHash).catch(() => undefined);
        payment = (await outside("get_payment", [{ payment_hash: sent.payment_hash }])) as typeof payment;
        status = payment.status;
        await sleep(3000);
      }
      console.log(`payment ${paymentHash} ${status} fee ${payment.fee ?? "?"} ${payment.failed_error ?? ""}`);
      expect(status).toBe("Success");
      // get_payment carries no route, so the channels say which way it went: the outside node's
      // channel to bottle paid the amount and bottle's fee; its direct channel to the hub moved nothing.
      const after = await outsideChannels();
      const spent = local(channels, viaBottle!.channel_id) - local(after, viaBottle!.channel_id);
      console.log(`outside->bottle channel ${viaBottle!.channel_id} paid ${spent}`);
      expect(spent).toBeGreaterThanOrEqual(10n * 100_000_000n);
      for (const c of direct) expect(local(after, c.channel_id)).toBe(local(channels, c.channel_id));
    } finally {
      for (const c of direct) await outside("update_channel", [{ channel_id: c.channel_id, enabled: true }]).catch(() => undefined);
      stop = true;
      await serving;
    }
    expect((await pocket.balance())?.spendable).toBeGreaterThan(0n);
    // The test's keys live only in this process: take everything back to the QA wallet before it ends.
    await pocket.takeOut();
  }, 40 * 60_000);
});
