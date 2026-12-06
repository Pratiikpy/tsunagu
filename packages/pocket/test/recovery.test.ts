import { describe, expect, test } from "vitest";
import { KitTooOldError, parseKitPayload, testnetDeps } from "../src/recovery.js";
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
