import { describe, expect, test } from "vitest";
import type { Gateway } from "@tsunagu/gateway";
import { buildJobs, hubFunds } from "../src/jobs.js";

const CKB = 100_000_000n;
function fakeGateway(capacities: bigint[]): Gateway {
  return {
    hubNodeInfo: async () => ({ pubkey: "02", default_funding_lock_script: { code_hash: "0x1", hash_type: "type", args: "0x2" } }),
    ckb: async (method: string, params: unknown[]) => {
      if (method !== "get_cells") throw new Error(method);
      const cursor = (params[3] as string | null) ?? "0";
      const start = Number(cursor);
      const page = capacities.slice(start, start + 100);
      return { objects: page.map((c) => ({ output: { capacity: `0x${c.toString(16)}` } })), last_cursor: String(start + page.length) };
    },
  } as unknown as Gateway;
}

describe("hub funds", () => {
  test("adds every plain coin and counts the ones big enough to fund an opening, across pages", async () => {
    const caps = [...Array.from({ length: 150 }, () => 1100n * CKB), 61n * CKB];
    await expect(hubFunds(fakeGateway(caps))).resolves.toEqual({ total: 150n * 1100n * CKB + 61n * CKB, coins: 150 });
  });
  test("the funds job alerts when the hub is low, and passes when it isn't", async () => {
    const job = (caps: bigint[]) => buildJobs({ db: {} as never, gateway: fakeGateway(caps), payments: {} as never, idleEvictMs: 1, push: null }).find((j) => j.name === "hub.funds")!;
    await expect(job([70n * CKB]).run()).rejects.toThrow(/low on funds: 70 CKB in 0 usable coins/);
    await expect(job(Array.from({ length: 12 }, () => 1000n * CKB)).run()).rejects.toThrow(/0 usable coins/);
    await expect(job(Array.from({ length: 4 }, () => 3000n * CKB)).run()).rejects.toThrow(/4 usable coins/);
    await expect(job(Array.from({ length: 10 }, () => 1100n * CKB)).run()).resolves.toBeUndefined();
  });
});
