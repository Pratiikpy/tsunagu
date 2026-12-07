/**
 * The runtime's routing for a token channel, with a scripted signer and hub: every call must reach
 * the channel of the asset it names, carry the token where the hub needs it, and refuse a payment
 * whose asset differs from what the server recorded. The real signer and hub are exercised by
 * test/live/token-channel.live.test.ts.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { installHost } from "../src/host.js";
import { kitKeyFromPrf, openKit, type SealedKit } from "../src/kit.js";
import { Pocket, type PocketApi, type RequestTerms, type WasmModule, type WasmWallet } from "../src/runtime.js";
import { devTokenAsset, TOKEN_FEE_RESERVE_SHANNONS, type Script } from "../src/assets.js";
import type { SignerStore } from "../src/idb-store.js";

const CKB_CH = `0x${"c1".repeat(32)}`;
const TOKEN_CH = `0x${"70".repeat(32)}`;
const asset = devTokenAsset({ code_hash: "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95", hash_type: "data2", args: `0x${"32".repeat(32)}` });
const exit: Script = { code_hash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8", hash_type: "type", args: `0x${"ab".repeat(20)}` };
const reserveLock: Script = { ...exit, args: `0x${"5e".repeat(20)}` };

type Call = { fn: string; args: unknown[] };

function memoryStore(): SignerStore & Pick<SignerStore, "get" | "put"> {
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

interface Hub {
  rpc: Call[];
  channels: Array<Record<string, unknown>>;
  terms: Map<string, RequestTerms>;
  reserve: bigint;
  kits: SealedKit[];
}

function setup(hub: Hub, calls: Call[], refuseOnce: { message: string | null }) {
  const record = (fn: string) => (...args: unknown[]) => { calls.push({ fn, args }); return Promise.resolve("true"); };
  const wallet: WasmWallet = {
    tenantId: () => "tenant",
    tenantToken: () => "token",
    rootSecretHex: () => "11".repeat(32),
    sessionStateJson: () => "{}",
    beginRegistration: () => "{}",
    finishRegistration: () => undefined,
    allocatePendingChannel: async () => "{}",
    async openTenantChannel(requestJson: string, networkJson: string) {
      calls.push({ fn: "openTenantChannel", args: [JSON.parse(requestJson), JSON.parse(networkJson)] });
      const host = (globalThis as unknown as { tsunaguHost: { openChannelWithExternalFunding(t: string, r: string): Promise<string> } }).tsunaguHost;
      return host.openChannelWithExternalFunding("token", requestJson);
    },
    openingExitVerified: async () => JSON.stringify({ has_verified_opening_exit: true, local_complete: true, remote_record: true }),
    async handleChannelStatus(channelId: string) {
      calls.push({ fn: "handleChannelStatus", args: [channelId] });
      if (refuseOnce.message && channelId === TOKEN_CH) {
        const m = refuseOnce.message;
        refuseOnce.message = null;
        throw new Error(m);
      }
      return JSON.stringify({ outcome: "idle" });
    },
    authorizeInvoice: record("authorizeInvoice"),
    authorizeHoldInvoice: record("authorizeHoldInvoice"),
    authorizePayment: record("authorizePayment"),
    authorizeFulfillment: record("authorizeFulfillment"),
    authorizeClose: record("authorizeClose") as WasmWallet["authorizeClose"],
    async authorizeCloseAsset(...args: unknown[]) { calls.push({ fn: "authorizeCloseAsset", args }); return JSON.stringify({ local_fee_share: 470 }); },
    authorizeCancellation: record("authorizeCancellation"),
    authorizePreimageRelease: record("authorizePreimageRelease") as WasmWallet["authorizePreimageRelease"],
    exportRecoveryKit: async () => "{\"v\":1}",
    reserveLockJson: () => JSON.stringify(reserveLock),
    sweepReserve: record("sweepReserve") as WasmWallet["sweepReserve"],
  };
  const wasm = {
    TsunaguWallet: {
      createDurable: async () => wallet,
      openDurable: async () => wallet,
      openingNetworkJson: () => JSON.stringify({ funding_lock: "0x", commitment_lock: "0x", commitment_cell_deps: 3, epoch_duration_ms: 2000, minimum_shutdown_fee: 100000000 }),
      paymentHash: (p: string) => `0x${p.slice(2, 66).split("").reverse().join("")}`,
    },
    CreatorPledgeKey: { fromRoot: () => { throw new Error("unused"); } },
    fanCreatePledge: () => "",
    verifyAttestation: () => false,
  } as unknown as WasmModule;
  const api: PocketApi = {
    async tenant(method, params) {
      hub.rpc.push({ fn: method, args: params });
      if (method === "open_channel_with_external_funding") {
        const req = params[0] as { funding_udt_type_script?: unknown };
        return { channel_id: req.funding_udt_type_script ? TOKEN_CH : CKB_CH, unsigned_funding_tx: { tx: 1 }, opening_context: { remote_shutdown_script: exit, local_reserved_ckb_amount: "0x436d81500" } };
      }
      if (method === "list_channels") return { channels: hub.channels };
      if (method === "get_channel_signing_status") return { status: {} };
      if (method === "new_invoice") return { invoice_address: "fibd1..." };
      if (method === "get_payment") return { status: "Success" };
      if (method === "get_invoice") return { status: "Open" };
      return {};
    },
    async ckb(method) {
      if (method === "get_cells_capacity") return { capacity: `0x${hub.reserve.toString(16)}` };
      if (method === "get_block_by_number") return { transactions: [{ hash: "0x00" }, { hash: `0x${"9d".repeat(32)}` }] };
      return null;
    },
    register: async () => ({}),
    saveKit: async (k) => { hub.kits.push(k); },
    contracts: async () => ({ fundingLock: new Uint8Array(), commitmentLock: new Uint8Array() }),
    uploadHashes: async () => undefined,
    unusedHashes: async () => 100,
    requestTerms: async (h) => hub.terms.get(h) ?? null,
    sendTransaction: async () => `0x${"ee".repeat(32)}`,
  };
  installHost(api, memoryStore());
  return { wasm, api };
}

const channel = (id: string, extra: Record<string, unknown> = {}) => ({
  channel_id: id, local_balance: "0x0", remote_balance: "0x0", offered_tlc_balance: "0x0", received_tlc_balance: "0x0", pending_tlcs: [], state: { state_name: "ChannelReady" }, ...extra,
});

describe("a pocket with a token channel", () => {
  let hub: Hub;
  let calls: Call[];
  let refuse: { message: string | null };
  let pocket: Pocket;
  let key: CryptoKey;

  beforeEach(async () => {
    hub = { rpc: [], channels: [], terms: new Map(), reserve: 0n, kits: [] };
    calls = [];
    refuse = { message: null };
    const { wasm, api } = setup(hub, calls, refuse);
    key = await kitKeyFromPrf(new Uint8Array(32).fill(3));
    pocket = await Pocket.create(wasm, api, memoryStore(), { lspNodeId: "02aa", platformFeeBasisPoints: 100, chain: "dev", kitKey: key });
  });

  async function openToken() {
    hub.channels = [channel(TOKEN_CH, { local_balance: "0x1388" })];
    let funded: [Script, bigint] | null = null;
    await pocket.openTokenChannel({
      asset, tokenAmount: 5000n, shutdownScript: exit, fundingLockScript: exit, sign: async () => ({ signed_funding_tx: { signed: true } }),
      fundReserve: async (lock, shannons) => { funded = [lock, shannons]; hub.reserve += shannons; },
    });
    return funded;
  }

  test("will not open without its fee reserve, and asks the wallet for exactly what is missing", async () => {
    hub.channels = [channel(TOKEN_CH)];
    await expect(pocket.openTokenChannel({ asset, tokenAmount: 5000n, shutdownScript: exit, fundingLockScript: exit, sign: async () => ({}) })).rejects.toThrow(/aside/);
    expect(hub.rpc.some((c) => c.fn === "open_channel_with_external_funding")).toBe(false);
    hub.reserve = 30n * 100_000_000n;
    const funded = await openToken();
    expect(funded).toEqual([reserveLock, TOKEN_FEE_RESERVE_SHANNONS - 30n * 100_000_000n]);
  });

  test("replaces an opening the hub recorded as failed, and never a ready channel", async () => {
    hub.reserve = TOKEN_FEE_RESERVE_SHANNONS;
    await openToken();
    const open = (replacingFailedOpening?: string) => pocket.openTokenChannel({
      asset, tokenAmount: 5000n, shutdownScript: exit, fundingLockScript: exit, sign: async () => ({ signed_funding_tx: { signed: true } }),
      ...(replacingFailedOpening ? { replacingFailedOpening } : {}),
    });
    const openings = () => hub.rpc.filter((c) => c.fn === "open_channel_with_external_funding").length;
    // ADR-27: the pocket's half of an opening the hub dropped stays in its funding state.
    hub.channels = [channel(TOKEN_CH, { state: { state_name: "AwaitingTxSignatures" } })];
    await expect(open()).rejects.toThrow(/already holds/);
    await expect(open(`0x${"99".repeat(32)}`)).rejects.toThrow(/already holds/);
    expect(openings()).toBe(1);
    await open(TOKEN_CH);
    expect(openings()).toBe(2);
    hub.channels = [channel(TOKEN_CH)];
    await expect(open(TOKEN_CH)).rejects.toThrow(/already holds/);
    expect(openings()).toBe(2);
  });

  test("opens with the token on the request, the token's deps in the network, and the exit in the kit", async () => {
    await openToken();
    const open = calls.find((c) => c.fn === "openTenantChannel");
    const [request, network] = open?.args as [Record<string, unknown>, Record<string, unknown>];
    expect(request.funding_udt_type_script).toEqual(asset.typeScript);
    expect(request.funding_amount).toBe("0x1388");
    expect(network.commitment_cell_deps).toBe(3);
    expect(pocket.tokenChannelId).toBe(TOKEN_CH);
    expect(pocket.channelId).toBeNull();
    const submit = hub.rpc.find((c) => c.fn === "submit_signed_funding_tx");
    expect(submit?.args[0]).toEqual({ channel_id: TOKEN_CH, signed_funding_tx: { signed: true } });
    const kit = JSON.parse(await openKit(hub.kits.at(-1) as SealedKit, key)) as { v: number; exits: Array<{ channelId: string; asset?: unknown }> };
    expect(kit.v).toBe(3);
    expect(kit.exits).toEqual([{ channelId: TOKEN_CH, local: exit, remote: exit, asset }]);
  });

  test("requests, pays and reports balances in the asset asked for", async () => {
    await openToken();
    hub.channels = [channel(TOKEN_CH, { local_balance: "0x1388", remote_balance: "0x64" })];
    const req = await pocket.request(100n, "x", asset);
    const invoice = hub.rpc.find((c) => c.fn === "new_invoice")?.args[0] as Record<string, unknown>;
    expect(invoice.udt_type_script).toEqual(asset.typeScript);
    expect(calls.find((c) => c.fn === "authorizeInvoice")?.args[0]).toBe(TOKEN_CH);
    await expect(pocket.request(100n, "x")).rejects.toThrow(/no channel/);
    expect(await pocket.pay("fibd1...", req.paymentHash, 1000n, undefined, 1000, asset)).toBe("Success");
    expect(calls.find((c) => c.fn === "authorizePayment")?.args[0]).toBe(TOKEN_CH);
    const b = await pocket.balances();
    expect(b.ckb).toBeNull();
    expect(b.token?.balance.spendable).toBe(5000n);
    expect(b.token?.asset).toEqual(asset);
    expect(b.tokenChannelCkbLocked).toBe(181n * 100_000_000n);
    expect(b.feeReserve).toBe(TOKEN_FEE_RESERVE_SHANNONS);
    expect(await pocket.balance(asset)).toEqual({ spendable: 5000n, onTheWay: 0n, held: 0n });
    const other = devTokenAsset({ ...asset.typeScript, args: `0x${"44".repeat(32)}` });
    await expect(pocket.request(1n, "x", other)).rejects.toThrow(/holds RUSD, not/);
    expect(await pocket.balance(other)).toBeNull();
  });

  test("refuses an amount it cannot authorize exactly, before asking the hub", async () => {
    await openToken();
    const before = hub.rpc.length;
    await expect(pocket.request(2n ** 60n, "x", asset)).rejects.toThrow(/too large/);
    expect(hub.rpc.length).toBe(before);
  });

  test("a payment arriving on a pool hash is accepted only in the asset the server recorded", async () => {
    await openToken();
    await pocket.fillHashPool(102);
    const hashes = (pocket as unknown as { preimages: Map<string, string> }).preimages;
    const [ckbTerms, tokenTerms] = [...hashes.keys()];
    hub.terms.set(ckbTerms as string, { amount: "100" });
    hub.terms.set(tokenTerms as string, { amount: "100", udtTypeScript: asset.typeScript });
    const inbound = (h: string) => ({ amount: "0x64", payment_hash: h, status: { Inbound: "AnnounceWaitPrevAck" } });
    hub.channels = [channel(TOKEN_CH, { pending_tlcs: [inbound(ckbTerms as string), inbound(tokenTerms as string)] })];
    refuse.message = "commitment validation: TLC has no local payment authorization";
    await pocket.pump();
    const authorized = calls.filter((c) => c.fn === "authorizeInvoice").map((c) => JSON.parse(c.args[1] as string).payment_hash);
    expect(authorized).toEqual([tokenTerms]);
  });

  test("takes the tokens out with the token's close size, and returns the fee reserve after", async () => {
    await openToken();
    await expect(pocket.returnFeeReserve()).rejects.toThrow(/stays while/);
    hub.channels = [channel(TOKEN_CH, { local_balance: "0x1388" })];
    const states = ["ChannelReady", "Closed"];
    const tenant = pocket["api"].tenant;
    pocket["api"].tenant = async (method, params, token) => {
      if (method === "shutdown_channel") hub.channels = [channel(TOKEN_CH, { state: { state_name: states[1] } })];
      return tenant(method, params, token);
    };
    expect(await pocket.takeOut(1000, asset)).toEqual({ closeFee: 470n });
    const close = calls.find((c) => c.fn === "authorizeCloseAsset");
    expect(close?.args).toEqual([TOKEN_CH, JSON.stringify(exit), JSON.stringify(exit), JSON.stringify(asset.typeScript), 3, 1000, 0]);
    expect(hub.rpc.find((c) => c.fn === "shutdown_channel")?.args[0]).toEqual({ channel_id: TOKEN_CH, close_script: exit, force: false });
    const sweep = calls.find((c) => c.fn === "sweepReserve");
    expect(sweep).toBeUndefined();
    (pocket["wallet"] as { sweepReserve: WasmWallet["sweepReserve"] }).sweepReserve = async (dest, dep) => {
      expect(JSON.parse(dest)).toEqual(exit);
      expect(JSON.parse(dep)).toEqual({ out_point: { tx_hash: `0x${"9d".repeat(32)}`, index: "0x0" }, dep_type: "dep_group" });
      return JSON.stringify({ outcome: "signed", transaction: { t: 1 }, amount: 9_999_000_000, fee: 1000 });
    };
    expect(await pocket.returnFeeReserve()).toEqual({ amount: 9_999_000_000n, txHash: `0x${"ee".repeat(32)}` });
  });
});
