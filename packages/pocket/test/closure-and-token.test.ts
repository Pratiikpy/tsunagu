/**
 * Audit 09 P1-1 and P1-6, against a scripted signer, hub and chain:
 * - a channel the hub force-closed is followed on chain through closing, the safety wait, the
 *   pocket's own settlement signature, and the transactions that paid its exit address;
 * - the tenant token is renewed a week before it lapses, and once more on a call the hub refuses.
 * The live dev-chain version of the first is test/live/force-close.live.test.ts.
 */
import { describe, expect, test } from "vitest";
import { installHost } from "../src/host.js";
import { kitKeyFromPrf } from "../src/kit.js";
import { Pocket, TenantTokenExpired, TOKEN_RENEW_AHEAD_MS, type PocketApi, type WasmModule, type WasmWallet } from "../src/runtime.js";
import { closureStage } from "../src/closure.js";
import type { SignerStore } from "../src/idb-store.js";
import type { Script } from "../src/assets.js";

const CH = `0x${"c1".repeat(32)}`;
const FUNDING_TX = `0x${"f0".repeat(32)}`;
const COMMIT_TX = `0x${"c0".repeat(32)}`;
const SETTLE_TX = `0x${"5e".repeat(32)}`;
const EXIT: Script = { code_hash: `0x${"9b".repeat(32)}`, hash_type: "type", args: `0x${"ab".repeat(20)}` };
const FUNDING_LOCK: Script = { code_hash: `0x${"6c".repeat(32)}`, hash_type: "type", args: `0x${"01".repeat(20)}` };
/** A commitment lock: 36 bytes of prefix (pubkey hash, delay, number) and more. */
const COMMITMENT_LOCK: Script = { code_hash: `0x${"74".repeat(32)}`, hash_type: "type", args: `0x${"0c".repeat(36)}${"ee".repeat(20)}` };
const utf8 = (s: string) => [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("");

function memoryStore(): SignerStore {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    insertIfAbsent: async (k, v) => (m.has(k) ? false : (m.set(k, v), true)),
    compareAndSwap: async (k, e, v) => ((m.get(k) ?? null) === e ? (m.set(k, v), true) : false),
    put: async (k, v) => { m.set(k, v); },
    delete: async (k) => { m.delete(k); },
    dump: async () => [...m.entries()],
    close: () => undefined,
  };
}

interface World {
  /** What the chain holds: the commitment once the hub broadcast it, the settlement once sent. */
  committed: { commitment: boolean; settlement: boolean };
  watchtowerAsks: boolean;
  signedTo: Script[];
  submitted: unknown[];
  configured: string[];
  clock: number;
  tokenExpiresAt: number;
  token: string;
  registrations: unknown[];
  hubCalls: string[];
  invoices: unknown[];
  staleView?: boolean;
}

function setup(w: World) {
  const wallet = {
    tenantId: () => "tenant",
    tenantToken: () => w.token,
    rootSecretHex: () => "11".repeat(32),
    sessionStateJson: () => "{}",
    beginRegistration: (_lsp: string, now: number) => JSON.stringify({ root_signer_pubkey: "02bb", request_id: `r${w.registrations.length}`, signed_at: now, signature: "00" }),
    finishRegistration(json: string) {
      const r = JSON.parse(json) as { access_token: string; expires_at_ms: number };
      w.token = r.access_token;
      w.tokenExpiresAt = r.expires_at_ms;
    },
    isTokenNearExpiry: (now: number, ahead: number) => w.tokenExpiresAt <= now + ahead,
    async authorizeInvoice() { return {}; },
    async handleChannelStatus() { return JSON.stringify({ outcome: "idle" }); },
    exportRecoveryKit: async () => "{\"v\":1}",
    async signWatchtower(channelId: string, statusJson: string, destinationJson: string, maxFee: number) {
      expect(channelId).toBe(CH);
      expect(JSON.parse(statusJson)).toHaveProperty("status.type", "ExternalFundingRequired");
      expect(maxFee).toBeLessThanOrEqual(200_000);
      w.signedTo.push(JSON.parse(destinationJson) as Script);
      return JSON.stringify({ outcome: "submit", fee: 1000, params: { channel_id: channelId, signature: "sig" } });
    },
  } as unknown as WasmWallet;
  const wasm = {
    TsunaguWallet: { openDurable: async () => wallet, paymentHash: (p: string) => `0x${p.slice(2).split("").reverse().join("")}` },
    async configureChain(auth: Uint8Array) { w.configured.push(`chain:${auth.length}`); },
    async configureDeployed() { w.configured.push("deployed"); },
  } as unknown as WasmModule;
  const outpoint = `${FUNDING_TX}00000000`;
  const ckb = async (method: string, params: unknown[]): Promise<unknown> => {
    const hash = params[0] as string;
    if (method === "get_transaction") {
      if (hash === FUNDING_TX) return { transaction: { inputs: [], outputs: [{ capacity: "0x1", lock: FUNDING_LOCK, type: null }], outputs_data: ["0x"] }, tx_status: { status: "committed", block_hash: "0xb0" } };
      if (hash === COMMIT_TX && w.committed.commitment) return { transaction: { inputs: [{ previous_output: { tx_hash: FUNDING_TX, index: "0x0" } }], outputs: [{ capacity: "0x2", lock: COMMITMENT_LOCK, type: null }], outputs_data: ["0x"] }, tx_status: { status: "committed", block_hash: "0xb1" } };
      if (hash === SETTLE_TX && w.committed.settlement) return { transaction: { inputs: [{ previous_output: { tx_hash: COMMIT_TX, index: "0x0" } }], outputs: [{ capacity: "0x174876e800", lock: EXIT, type: null }], outputs_data: ["0x"] }, tx_status: { status: "committed", block_hash: "0xb2" } };
      return null;
    }
    if (method === "get_header") return { timestamp: "0x1000" };
    if (method === "get_transactions") {
      const q = params[0] as { script: Script; script_search_mode?: string };
      if (q.script.args === FUNDING_LOCK.args) return { objects: w.committed.commitment ? [{ tx_hash: COMMIT_TX, io_type: "input" }] : [], last_cursor: "0x" };
      if (q.script_search_mode === "prefix") return { objects: w.committed.settlement ? [{ tx_hash: SETTLE_TX, io_type: "input" }] : [], last_cursor: "0x" };
    }
    return null;
  };
  const api: PocketApi = {
    async tenant(method, params, token) {
      w.hubCalls.push(method);
      if (token !== w.token || w.clock >= w.tokenExpiresAt) throw new TenantTokenExpired();
      if (method === "list_channels") return { channels: [{ channel_id: CH, channel_outpoint: outpoint, local_balance: "0x0", offered_tlc_balance: "0x0", received_tlc_balance: "0x0", state: { state_name: w.staleView ? "ChannelReady" : "Closed" } }] };
      if (method === "get_watchtower_signing_status") return { status: w.watchtowerAsks ? { type: "ExternalFundingRequired", request_id: "0x01", content: {}, expires_at_ms: "0x1" } : { type: "NoSignatureRequired" } };
      if (method === "submit_watchtower_signature") { w.submitted.push(params[0]); return null; }
      if (method === "get_payment") return { status: "Success" };
      if (method === "new_invoice") { w.invoices.push(params[0]); return { invoice_address: "fib..." }; }
      return {};
    },
    ckb,
    register: async () => ({}),
    async renewToken(request) {
      w.registrations.push(request);
      return { tenant: { tenant_id: "tenant" }, access_token: `token-${w.registrations.length}`, expires_at_ms: w.clock + 30 * 86_400_000 };
    },
    saveKit: async () => undefined,
    contracts: async () => ({ fundingLock: new Uint8Array(1), commitmentLock: new Uint8Array(1), auth: new Uint8Array(7) }),
    uploadHashes: async () => undefined,
    unusedHashes: async () => 100,
    requestTerms: async () => null,
  };
  return { wasm, api };
}

function newWorld(): World {
  return { committed: { commitment: false, settlement: false }, watchtowerAsks: false, signedTo: [], submitted: [], configured: [], clock: 0, tokenExpiresAt: 30 * 86_400_000, token: "token-0", registrations: [], hubCalls: [], invoices: [] };
}

async function openPocket(w: World, chain: "dev" | "testnet" | "mainnet" = "dev") {
  const { wasm, api } = setup(w);
  const meta = memoryStore();
  installHost(api, memoryStore());
  await meta.put(utf8("root"), utf8("11".repeat(32)));
  await meta.put(utf8("state"), utf8("{}"));
  await meta.put(utf8("channel"), utf8(CH));
  await meta.put(utf8("exit"), utf8(JSON.stringify({ channelId: CH, local: EXIT, remote: FUNDING_LOCK })));
  return (await Pocket.open(wasm, api, meta, { lspNodeId: "02aa", platformFeeBasisPoints: 100, chain, kitKey: await kitKeyFromPrf(new Uint8Array(32).fill(3)) })) as Pocket;
}

describe("a live pocket brings its money home after the hub force-closes its channel (P1-1)", () => {
  test("closing, the safety wait, the pocket's own signature, and the proof on chain", async () => {
    const w = newWorld();
    const pocket = await openPocket(w);

    // The hub says closed, nothing is on chain yet: closing, and nothing is signed.
    expect((await pocket.closures()).map((c) => c.stage)).toEqual(["closing"]);
    expect(await pocket.answerWatchtower()).toBe(false);

    // The commitment is on chain; the safety wait runs and the watchtower has nothing to ask yet.
    w.committed.commitment = true;
    const waiting = await pocket.closures();
    expect(waiting[0]).toMatchObject({ stage: "waiting", closingTx: COMMIT_TX, byYou: false, arrived: 0n });
    expect(waiting[0]?.waitEndsAt).toBeGreaterThan(0x1000);
    expect(await pocket.answerWatchtower()).toBe(false);
    expect(w.signedTo).toHaveLength(0);

    // The wait is over: the pocket signs its settlement to its own exit script, as recovery does.
    w.watchtowerAsks = true;
    expect(await pocket.answerWatchtower()).toBe(true);
    expect(w.configured).toEqual(["chain:7"]);
    expect(w.signedTo).toEqual([EXIT]);
    expect(w.submitted).toHaveLength(1);
    expect((await pocket.closures())[0]?.stage).toBe("returning");

    // The chain shows the settlement: returned, with the transaction that paid the exit address.
    w.committed.settlement = true;
    const done = (await pocket.closures())[0];
    expect(done).toMatchObject({ stage: "returned", arrived: 100_000_000_000n, proofTxs: [SETTLE_TX], destination: EXIT });
  });

  test("a pocket whose own view still reads open finds the close on chain", async () => {
    const w = newWorld();
    w.staleView = true;
    const pocket = await openPocket(w);
    expect(await pocket.closures()).toEqual([]);
    w.committed.commitment = true;
    expect((await pocket.closures()).map((c) => c.stage)).toEqual(["waiting"]);
  });

  test("the stage never claims money arrived before the chain shows it", () => {
    expect(closureStage({ closingTx: null, complete: false, signed: true })).toBe("closing");
    expect(closureStage({ closingTx: COMMIT_TX, complete: false, signed: true })).toBe("returning");
    expect(closureStage({ closingTx: COMMIT_TX, complete: false, signed: false })).toBe("waiting");
    expect(closureStage({ closingTx: COMMIT_TX, complete: true, signed: false })).toBe("returned");
  });
});

describe("the tenant token is renewed (P1-6)", () => {
  test("a week before it lapses, with a fresh proof, and the new token is used from then on", async () => {
    const w = newWorld();
    const pocket = await openPocket(w);
    w.clock = 22 * 86_400_000; // eight days left: not due
    expect(await pocket.renewTokenIfDue(w.clock)).toBe(false);
    w.clock = 23 * 86_400_000 + 1; // under seven days left
    expect(await pocket.renewTokenIfDue(w.clock, TOKEN_RENEW_AHEAD_MS)).toBe(true);
    expect(w.registrations).toHaveLength(1);
    // The proof is signed at the real time: the hub refuses one older than five minutes.
    expect(Math.abs((w.registrations[0] as { signed_at: number }).signed_at - Date.now())).toBeLessThan(60_000);
    expect(w.token).toBe("token-1");
    expect(w.tokenExpiresAt).toBe(w.clock + 30 * 86_400_000);
    expect(await pocket.paymentRecord(`0x${"cc".repeat(32)}`)).toBe("Success");
    expect(w.registrations).toHaveLength(1);
  });

  test("a token that already lapsed is renewed on use, and the refused call goes through", async () => {
    const w = newWorld();
    const pocket = await openPocket(w);
    w.clock = 31 * 86_400_000; // a month away: the hub refuses the old token
    expect(await pocket.paymentRecord(`0x${"aa".repeat(32)}`)).toBe("Success");
    expect(w.registrations).toHaveLength(1);
    expect(w.hubCalls.filter((m) => m === "get_payment")).toHaveLength(2);
  });

  test("two calls refused at once renew only once", async () => {
    const w = newWorld();
    const pocket = await openPocket(w);
    w.clock = 31 * 86_400_000;
    await Promise.all([pocket.paymentRecord(`0x${"aa".repeat(32)}`), pocket.paymentRecord(`0x${"bb".repeat(32)}`), pocket.renewToken()]);
    expect(w.registrations).toHaveLength(1);
  });
});

describe("the invoice currency follows the pocket's network (P2-4)", () => {
  test.each([["dev", "Fibd"], ["testnet", "Fibt"], ["mainnet", "Fibb"]] as const)("%s requests are in %s", async (chain, currency) => {
    const w = newWorld();
    const pocket = await openPocket(w, chain);
    await pocket.request(1_000n, "a treat");
    expect(w.invoices).toEqual([expect.objectContaining({ currency })]);
  });
});
