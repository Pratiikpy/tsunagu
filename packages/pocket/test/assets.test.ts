import { describe, expect, test } from "vitest";
import { devTokenAsset, DEV_XUDT, leU128, resolveAssetDeps, sameScript, TESTNET_RUSD, tokenBalanceAt, tokenChannelCkbReserve } from "../src/assets.js";

const CKB = 100_000_000n;
const secp = { code_hash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8", hash_type: "type", args: `0x${"ab".repeat(20)}` };
const xudt = { code_hash: DEV_XUDT.codeHash, hash_type: "data2", args: `0x${"32".repeat(32)}` };
const amount = (n: bigint) => `0x${[...Array(16)].map((_, i) => ((n >> BigInt(8 * i)) & 0xffn).toString(16).padStart(2, "0")).join("")}`;

describe("token assets", () => {
  test("the CKB a token channel locks matches Fiber's reserved_capacity for a short-args lock", () => {
    // 8 capacity + (32 + 1 + 58) commitment-sized lock + (32 + 1 + 32) xUDT type + 16 amount = 180 CKB, + 1 CKB fee.
    expect(tokenChannelCkbReserve(secp, devTokenAsset(xudt))).toBe(181n * CKB);
  });
  test("a lock with longer args than a commitment lock reserves for its own size", () => {
    const long = { ...secp, args: `0x${"cd".repeat(70)}` };
    expect(tokenChannelCkbReserve(long, devTokenAsset(xudt))).toBe(193n * CKB);
  });
  test("a dev token must be an XUDT instance, and its script is normalized", () => {
    expect(() => devTokenAsset({ ...xudt, code_hash: `0x${"11".repeat(32)}` })).toThrow(/XUDT/);
    expect(() => devTokenAsset({ ...xudt, hash_type: "type" })).toThrow(/XUDT/);
    const upper = devTokenAsset({ ...xudt, args: xudt.args.toUpperCase().replace("0X", "0x") });
    expect(upper.typeScript.args).toBe(xudt.args);
    expect(upper.cellDeps).toEqual([{ ...DEV_XUDT.dep, dataHash: DEV_XUDT.codeHash }]);
  });
  test("scripts compare exactly, ignoring hex case", () => {
    expect(sameScript(xudt, { ...xudt, args: xudt.args.toUpperCase().replace("0X", "0x") })).toBe(true);
    expect(sameScript(xudt, { ...xudt, args: `0x${"33".repeat(32)}` })).toBe(false);
    expect(sameScript(null, null)).toBe(true);
    expect(sameScript(xudt, null)).toBe(false);
  });
  test("xUDT amounts read as 16-byte little-endian, with extra data ignored", () => {
    expect(leU128(amount(5000n))).toBe(5000n);
    expect(leU128(`${amount((1n << 127n) + 3n)}ffff`)).toBe((1n << 127n) + 3n);
    expect(leU128("0x01")).toBe(0n);
  });
  test("deps resolve: code cells by out point with their data hash, type-id cells by lookup", async () => {
    expect(await resolveAssetDeps(devTokenAsset(xudt), async () => { throw new Error("no lookup needed"); })).toEqual([
      { tx_hash: DEV_XUDT.dep.outPoint.tx_hash, index: 9, dep_type: 0, data_hash: DEV_XUDT.codeHash },
    ]);
    const found = await resolveAssetDeps(TESTNET_RUSD, async () => ({ objects: [{ out_point: { tx_hash: `0x${"aa".repeat(32)}`, index: "0x2" } }] }));
    expect(found).toEqual([{ tx_hash: `0x${"aa".repeat(32)}`, index: 2, dep_type: 0, type_hash: TESTNET_RUSD.typeScript.code_hash }]);
    await expect(resolveAssetDeps(TESTNET_RUSD, async () => ({ objects: [] }))).rejects.toThrow(/couldn't be found/);
    await expect(resolveAssetDeps(TESTNET_RUSD, async () => ({ objects: [{}, {}] }))).rejects.toThrow(/couldn't be found/);
  });
  test("a token balance sums every cell, page by page", async () => {
    const pages = [Array(100).fill({ output_data: amount(2n) }), [{ output_data: amount(7n) }]];
    let calls = 0;
    const total = await tokenBalanceAt(secp, devTokenAsset(xudt), async (_m, params) => {
      expect((params[0] as { filter: { script: unknown } }).filter.script).toEqual(xudt);
      if (calls === 1) expect(params[3]).toBe("cursor-1");
      return { objects: pages[calls++] ?? [], last_cursor: `cursor-${calls}` };
    });
    expect(total).toBe(207n);
    expect(calls).toBe(2);
  });
});
