/** Audit 09 P1-3: the signer's chain reads are cross-checked against a node Tsunagu doesn't run. */
import { describe, expect, test } from "vitest";
import { ChainSourcesDisagree, crossCheckedCkb } from "../src/host.js";

const cell = (status: string, args = "0x01") => ({ status, cell: { output: { capacity: "0x1", lock: { code_hash: "0x9b", hash_type: "type", args } }, data: { hash: "0xdd" } } });
const independentAnswering = (result: unknown) => (async () => ({ ok: true, json: async () => ({ result }) })) as unknown as typeof fetch;

describe("cross-checked chain reads", () => {
  test("agreement passes the proxy's answer through", async () => {
    const ckb = crossCheckedCkb(async () => cell("live"), "https://independent", independentAnswering(cell("live")));
    expect(await ckb("get_live_cell", [{}, true])).toEqual(cell("live"));
  });

  test("a proxy forging a cell is refused", async () => {
    const ckb = crossCheckedCkb(async () => cell("live", "0xbad"), "https://independent", independentAnswering(cell("live")));
    await expect(ckb("get_live_cell", [{}, true])).rejects.toBeInstanceOf(ChainSourcesDisagree);
  });

  test("a proxy hiding a spend is refused", async () => {
    const ckb = crossCheckedCkb(async () => cell("live"), "https://independent", independentAnswering(cell("dead")));
    await expect(ckb("get_live_cell", [{}, true])).rejects.toBeInstanceOf(ChainSourcesDisagree);
  });

  test("a proxy claiming a transaction committed in another block is refused", async () => {
    const tx = (block: string) => ({ tx_status: { status: "committed", block_hash: block }, transaction: { hash: "0xaa" } });
    const ckb = crossCheckedCkb(async () => tx("0xb1"), "https://independent", independentAnswering(tx("0xb2")));
    await expect(ckb("get_transaction", ["0xaa"])).rejects.toBeInstanceOf(ChainSourcesDisagree);
  });

  test("an unreachable independent node falls back to the proxy, and other reads are not doubled", async () => {
    let asked = 0;
    const down = (async () => { asked++; throw new Error("offline"); }) as unknown as typeof fetch;
    const ckb = crossCheckedCkb(async () => cell("live"), "https://independent", down);
    expect(await ckb("get_live_cell", [{}, true])).toEqual(cell("live"));
    expect(await ckb("get_cells_capacity", [{}])).toEqual(cell("live"));
    expect(asked).toBe(1);
  });

  test("the dev chain has no independent node: the proxy alone", async () => {
    const primary = async () => 1;
    expect(crossCheckedCkb(primary, null)).toBe(primary);
  });
});
