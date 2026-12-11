import { describe, expect, test } from "vitest";
import type { Gateway } from "@tsunagu/gateway";
import { buildJobs, hubFunds, hubPocketContribution, hubTokens, rusdScript } from "../src/jobs.js";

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

describe("hub token funds", () => {
  const token = { code_hash: `0x${"50".repeat(32)}`, hash_type: "data2", args: `0x${"32".repeat(32)}` };
  const amount = (n: bigint) => `0x${[...Array(16)].map((_, i) => ((n >> BigInt(8 * i)) & 0xffn).toString(16).padStart(2, "0")).join("")}`;
  function tokenGateway(amounts: bigint[]): Gateway {
    return {
      hubNodeInfo: async () => ({ pubkey: "02", default_funding_lock_script: { code_hash: "0x1", hash_type: "type", args: "0x2" } }),
      ckb: async (_m: string, params: unknown[]) => {
        expect((params[0] as { filter: { script: unknown } }).filter.script).toEqual(token);
        return { objects: amounts.map((a) => ({ output_data: amount(a) })), last_cursor: "0" };
      },
    } as unknown as Gateway;
  }
  test("adds the token amounts in the hub's cells", async () => {
    await expect(hubTokens(tokenGateway([5n, 7n, 0n]), token)).resolves.toBe(12n);
  });
  test("the token funds job alerts below ten pockets' worth, and stays quiet when unset", async () => {
    const job = (amounts: bigint[]) => buildJobs({ db: {} as never, gateway: tokenGateway(amounts), payments: {} as never, idleEvictMs: 1, push: null }).find((j) => j.name === "hub.token-funds")!;
    const saved = { s: process.env.RUSD_TYPE_SCRIPT, c: process.env.HUB_POCKET_TOKEN_CONTRIBUTION, d: process.env.DEV_CHAIN };
    process.env.DEV_CHAIN = "true"; // the override names the dev chain's token, and only the dev chain reads it
    process.env.RUSD_TYPE_SCRIPT = JSON.stringify(token);
    process.env.HUB_POCKET_TOKEN_CONTRIBUTION = "100000000000";
    try {
      await expect(job([500_000_000_000n]).run()).rejects.toThrow(/low on RUSD: 5000 RUSD, enough for 5 more/);
      await expect(job([1_000_000_000_000n]).run()).resolves.toBeUndefined();
      process.env.HUB_POCKET_TOKEN_CONTRIBUTION = "0";
      await expect(job([]).run()).resolves.toBeUndefined();
    } finally {
      process.env.RUSD_TYPE_SCRIPT = saved.s;
      process.env.HUB_POCKET_TOKEN_CONTRIBUTION = saved.c;
      if (saved.s === undefined) delete process.env.RUSD_TYPE_SCRIPT;
      if (saved.c === undefined) delete process.env.HUB_POCKET_TOKEN_CONTRIBUTION;
      if (saved.d === undefined) delete process.env.DEV_CHAIN; else process.env.DEV_CHAIN = saved.d;
    }
  });
  test("knows RUSD per network", () => {
    expect(rusdScript({ DEV_CHAIN: "true" } as NodeJS.ProcessEnv)).toBeNull();
    expect(rusdScript({ CKB_NETWORK: "mainnet" } as NodeJS.ProcessEnv)).toBeNull();
    expect(rusdScript({} as NodeJS.ProcessEnv)?.hash_type).toBe("type");
    expect(rusdScript({ DEV_CHAIN: "true", RUSD_TYPE_SCRIPT: JSON.stringify(token) } as NodeJS.ProcessEnv)).toEqual(token);
    // Off the dev chain the override is ignored: a testnet worker never watches the dev token.
    expect(rusdScript({ RUSD_TYPE_SCRIPT: JSON.stringify(token) } as NodeJS.ProcessEnv)?.hash_type).toBe("type");
    expect(hubPocketContribution({} as NodeJS.ProcessEnv)).toBe(100_000_000_000n);
    expect(hubPocketContribution({ HUB_AUTO_ACCEPT_SHANNONS: "30000000000" } as NodeJS.ProcessEnv)).toBe(30_000_000_000n);
    // Auto-accept off (ADR-156): sized for the largest contribution the app gives, a creator's.
    expect(hubPocketContribution({ HUB_AUTO_ACCEPT_SHANNONS: "0" } as NodeJS.ProcessEnv)).toBe(100_000_000_000n);
    expect(hubPocketContribution({ HUB_AUTO_ACCEPT_SHANNONS: "0", HUB_POCKET_CREATOR_MAX_CKB: "600" } as NodeJS.ProcessEnv)).toBe(60_000_000_000n);
    expect(hubPocketContribution({ HUB_POCKET_CONTRIBUTION_CKB: "200", HUB_AUTO_ACCEPT_SHANNONS: "30000000000" } as NodeJS.ProcessEnv)).toBe(20_000_000_000n);
  });
});
