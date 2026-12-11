/** Audit 09 P2-4: the pocket's network is a choice of pinned profiles, not a hard-coded testnet. */
import { describe, expect, test } from "vitest";
import { ccc } from "@ckb-ccc/core";
import { deployedDeps, explorerTxUrl, NETWORKS, networkProfile } from "../src/network.js";
import { sighashDep } from "../src/assets.js";

const TYPE_ID = "0x00000000000000000000000000000000000000000000000000545950455f4944";

describe("network profiles", () => {
  test("each invoice currency is Fiber's for that chain (fiber-types invoice.rs)", () => {
    expect(NETWORKS.dev.currency).toBe("Fibd");
    expect(NETWORKS.testnet.currency).toBe("Fibt");
    expect(NETWORKS.mainnet.currency).toBe("Fibb");
  });

  test.each(["testnet", "mainnet"] as const)("%s: each lock's code hash is the type hash of its pinned type-id cell", (chain) => {
    const d = networkProfile(chain).deployment;
    expect(d).not.toBeNull();
    if (!d) return;
    const hashOf = (args: string) => ccc.Script.from({ codeHash: TYPE_ID, hashType: "type", args }).hash();
    expect(hashOf(d.fundingLockTypeIdArgs)).toBe(d.fundingLock.codeHash);
    expect(hashOf(d.commitmentLockTypeIdArgs)).toBe(d.commitmentLock.codeHash);
  });

  test("mainnet never reuses a testnet pin", () => {
    const t = NETWORKS.testnet.deployment;
    const m = NETWORKS.mainnet.deployment;
    expect(m?.fundingLock.codeHash).not.toBe(t?.fundingLock.codeHash);
    expect(m?.commitmentLock.codeHash).not.toBe(t?.commitmentLock.codeHash);
    expect(m?.auth.tx_hash).not.toBe(t?.auth.tx_hash);
    expect(m?.sighashDepGroup).not.toBe(t?.sighashDepGroup);
    expect(m?.independentCkbRpc).toMatch(/mainnet/);
  });

  test("deployed deps name the network's own cells; the dev chain has none", async () => {
    const ckb = async (_m: string, params: unknown[]) => {
      const args = (params[0] as { script: { args: string } }).script.args;
      return { objects: [{ out_point: { tx_hash: `0x${args.slice(2, 10).padEnd(64, "0")}`, index: "0x0" } }] };
    };
    const main = await deployedDeps("mainnet", ckb);
    expect(main.settlement[2]).toEqual({ tx_hash: NETWORKS.mainnet.deployment?.sighashDepGroup, index: 0, dep_type: 1 });
    expect((main.funding[0] as { type_hash: string }).type_hash).toBe(NETWORKS.mainnet.deployment?.fundingLock.codeHash);
    await expect(deployedDeps("dev", ckb)).rejects.toThrow(/genesis/);
    expect((await sighashDep("mainnet", ckb)).out_point.tx_hash).toBe(NETWORKS.mainnet.deployment?.sighashDepGroup);
  });

  test("explorer links exist only on public networks", () => {
    expect(explorerTxUrl("testnet", "0xab")).toBe("https://testnet.explorer.nervos.org/transaction/0xab");
    expect(explorerTxUrl("mainnet", "0xab")).toBe("https://explorer.nervos.org/transaction/0xab");
    expect(explorerTxUrl("dev", "0xab")).toBeNull();
  });
});
