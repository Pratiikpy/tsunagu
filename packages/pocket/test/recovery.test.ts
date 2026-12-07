import { describe, expect, test } from "vitest";
import { KitTooOldError, parseKitPayload, RecoveryPocket, testnetDeps, type RecoveryApi, type RecoveryWasm } from "../src/recovery.js";
import { kitKeyFromPrf, sealKit } from "../src/kit.js";
import { devTokenAsset, TESTNET_SIGHASH_DEP } from "../src/assets.js";

const lock = { code_hash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8", hash_type: "type", args: "0x01" };
const token = devTokenAsset({ code_hash: "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95", hash_type: "data2", args: `0x${"32".repeat(32)}` });

describe("recovery kit payload", () => {
  test("a v2 kit carries the channel and the user's own exit address", () => {
    const p = parseKitPayload(JSON.stringify({ v: 2, kit: "{\"v\":1}", exit: { channelId: "0xabc", local: lock, remote: {} } }));
    expect(p).toEqual({ kit: "{\"v\":1}", channelId: "0xabc", destination: lock, channels: [{ channelId: "0xabc", destination: lock, asset: null }] });
  });
  test("an older kit (no exit inside) is refused with a way forward, not guessed", () => {
    expect(() => parseKitPayload(JSON.stringify({ v: 1, root: "00", store: "", state: {} }))).toThrow(KitTooOldError);
  });
  test("a kit from before the pocket had money says there is nothing to recover", () => {
    expect(() => parseKitPayload(JSON.stringify({ v: 2, kit: "{}", exit: null }))).toThrow(/nothing was ever put in it/);
    expect(() => parseKitPayload(JSON.stringify({ v: 3, kit: "{}", exit: null, exits: [] }))).toThrow(/nothing was ever put in it/);
  });
  test("a v3 kit lists the CKB channel first and the token channel with its token", () => {
    const tokenLock = { ...lock, args: "0x02" };
    const p = parseKitPayload(JSON.stringify({ v: 3, kit: "{}", exit: { channelId: "0xc1", local: lock }, exits: [{ channelId: "0xt1", local: tokenLock, asset: token }, { channelId: "0xc1", local: lock }] }));
    expect(p.channelId).toBe("0xc1");
    expect(p.destination).toEqual(lock);
    expect(p.channels).toEqual([
      { channelId: "0xc1", destination: lock, asset: null },
      { channelId: "0xt1", destination: tokenLock, asset: token },
    ]);
  });
  test("a token-only v3 kit recovers the token channel as its primary", () => {
    const p = parseKitPayload(JSON.stringify({ v: 3, kit: "{}", exit: null, exits: [{ channelId: "0xt1", local: lock, asset: token }] }));
    expect(p.channelId).toBe("0xt1");
    expect(p.channels[0]?.asset).toEqual(token);
  });
  test("exits without a channel or an address are skipped, not guessed", () => {
    const p = parseKitPayload(JSON.stringify({ v: 3, kit: "{}", exits: [{ channelId: "0xt1" }, { local: lock }, { channelId: "0xc1", local: lock }] }));
    expect(p.channels.map((c) => c.channelId)).toEqual(["0xc1"]);
  });
});

describe("testnet settlement deps", () => {
  test("end with the sighash dep group the fee reserve's lock needs", async () => {
    const ckb = async (_m: string, params: unknown[]) => {
      const args = (params[0] as { script: { args: string } }).script.args;
      return { objects: [{ out_point: { tx_hash: `0x${args.slice(2, 10).padEnd(64, "0")}`, index: "0x0" } }] };
    };
    const deps = await testnetDeps(ckb);
    expect(deps.settlement).toHaveLength(3);
    expect(deps.settlement[2]).toEqual({ tx_hash: TESTNET_SIGHASH_DEP.out_point.tx_hash, index: 0, dep_type: 1 });
    expect(deps.funding).toHaveLength(2);
  });
});

describe("recovering a pocket that had RUSD in holds", () => {
  test("each channel reports its own held money, and the latest hold decides when everything is back", async () => {
    const key = await kitKeyFromPrf(crypto.getRandomValues(new Uint8Array(32)));
    const tokenLock = { ...lock, args: "0x02" };
    const payload = JSON.stringify({ v: 3, kit: "{}", exit: { channelId: "0xc1", local: lock }, exits: [{ channelId: "0xc1", local: lock }, { channelId: "0xt1", local: tokenLock, asset: token }] });
    const sealed = await sealKit(payload, key, 1);
    const wallet = {
      isRecoveryOnly: () => true, tenantId: () => "t", tenantToken: () => "tok", beginRegistration: () => "{}", finishRegistration: () => undefined,
      signWatchtower: async () => JSON.stringify({ outcome: "idle" }),
    };
    const wasm: RecoveryWasm = {
      TsunaguWallet: { restoreForRecovery: async () => wallet }, configureChain: async () => undefined, configureDeployed: async () => undefined, configureAssets: async () => undefined,
    };
    const api: RecoveryApi = {
      tenant: async () => null,
      ckb: async (method) => method === "get_cells" ? { objects: [{ out_point: { tx_hash: `0x${"11".repeat(32)}`, index: "0x0" }, output_data: "0x" }], last_cursor: "0x" } : { capacity: "0x0" },
      kit: async () => sealed,
      contracts: async () => ({ auth: new Uint8Array(), fundingLock: new Uint8Array(), commitmentLock: new Uint8Array() }),
      start: async () => ({
        registration: {}, balance: "20000000000", baseline: "0", closedAt: 1, held: "300000000", heldUntil: 1_000,
        channels: [
          { channelId: "0xc1", balance: "20000000000", baseline: "0", held: "300000000", heldUntil: 1_000 },
          { channelId: "0xt1", balance: "700000000", baseline: "0", held: "300000000", heldUntil: 5_000 },
        ],
      }),
      finish: async () => ({ closed: false, arrived: null, short: false }),
    };
    const pocket = await RecoveryPocket.begin(wasm, api, key, "0x00", "dev");
    const progress = await pocket.step();
    expect(progress.held).toBe(300_000_000n);
    expect(progress.heldUntil).toBe(5_000);
    expect(progress.channels.find((c) => c.asset)?.held).toBe(300_000_000n);
    expect(progress.channels.find((c) => !c.asset)?.held).toBe(300_000_000n);
  });
});

describe("a recovering device keeps signing until the settlement is complete on chain (ADR-35)", () => {
  /** A CKB-only pocket whose kit is restored; the watchtower and the server answer from `chain`. */
  async function recovering(chain: { asks: string; closed: boolean; arrived: bigint | null; destinationGrew: bigint }) {
    const key = await kitKeyFromPrf(crypto.getRandomValues(new Uint8Array(32)));
    const sealed = await sealKit(JSON.stringify({ v: 2, kit: "{}", exit: { channelId: "0xc1", local: lock } }), key, 1);
    let signatures = 0;
    const wallet = {
      isRecoveryOnly: () => true, tenantId: () => "t", tenantToken: () => "tok", beginRegistration: () => "{}", finishRegistration: () => undefined,
      signWatchtower: async () => JSON.stringify(chain.asks === "sign" ? { outcome: "submit", params: { step: 1 } }
        : chain.asks === "fee" ? { outcome: "needs_fee_input", reason: "settlement needs the pocket's CKB reserve: a timed-out payment can only be claimed with a second input" } : { outcome: "idle" }),
    };
    const wasm: RecoveryWasm = { TsunaguWallet: { restoreForRecovery: async () => wallet }, configureChain: async () => undefined, configureDeployed: async () => undefined };
    const api: RecoveryApi = {
      tenant: async (method) => { if (method === "submit_watchtower_signature") signatures++; return method === "get_watchtower_signing_status" ? { pending: true } : null; },
      ckb: async () => ({ capacity: `0x${chain.destinationGrew.toString(16)}` }),
      kit: async () => sealed,
      contracts: async () => ({ auth: new Uint8Array(), fundingLock: new Uint8Array(), commitmentLock: new Uint8Array() }),
      start: async () => ({ registration: {}, balance: "0", baseline: "0", closedAt: 1, held: "0", heldUntil: 0 }),
      finish: async () => ({ closed: chain.closed, arrived: chain.arrived, short: false }),
    };
    const pocket = await RecoveryPocket.begin(wasm, api, key, "0x00", "dev");
    return { pocket, signatures: () => signatures };
  }

  test("nothing free and the close confirmed: not done while the reserve's step is still to sign", async () => {
    // (a) The free balance (0) is trivially "there", but the pocket's reserve is still on chain.
    const chain = { asks: "sign", closed: false, arrived: 0n as bigint | null, destinationGrew: 0n };
    const r = await recovering(chain);
    const first = await r.pocket.step();
    expect(first.done).toBe(false);
    expect(first.signed).toBe(true);
    expect(r.signatures()).toBe(1);
    // The reserve's step lands; the server reads the settlement complete.
    Object.assign(chain, { asks: "idle", closed: true, arrived: 9_800_000_000n });
    const done = await r.pocket.step();
    expect(done.done).toBe(true);
    expect(done.received).toBe(9_800_000_000n);
  });

  test("money already at the address does not end it: the device answers every round until the server says complete", async () => {
    // (b, c) The address grew by more than the balance (a returned hold), but a step is still live.
    const chain = { asks: "sign", closed: false, arrived: 50_000_000_000n as bigint | null, destinationGrew: 60_000_000_000n };
    const r = await recovering(chain);
    for (let i = 0; i < 3; i++) expect((await r.pocket.step()).done).toBe(false);
    expect(r.signatures()).toBe(3);
    // What it shows as arrived is the settlement's own payments, not the address's growth.
    expect((await r.pocket.step()).received).toBe(50_000_000_000n);
  });

  test("a step the pocket can't pay the fee for is reported, so the person can top up the reserve", async () => {
    const chain = { asks: "fee", closed: false, arrived: null as bigint | null, destinationGrew: 0n };
    const r = await recovering(chain);
    const p = await r.pocket.step();
    expect(p.done).toBe(false);
    expect(p.channels[0]?.needsFeeReserve).toMatch(/second input/);
    expect(r.signatures()).toBe(0);
  });
});
