import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { judgeHeartbeat } from "@tsunagu/notify/ops";
import { startHeartbeat } from "../src/heartbeat.js";
import { startJobs } from "../src/schedule.js";
import { workerSettingsProblems } from "../src/settings.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const base = { DATABASE_URL: "postgres://x", HUB_RPC_URL: "http://hub:8227", LSP_OPERATOR_TOKEN: "t", CKB_RPC_URL: "https://ckb", TOKEN_KEY: "k" };

describe("worker settings", () => {
  test("a complete environment has no problems", () => {
    expect(workerSettingsProblems(base)).toEqual([]);
  });
  test("each missing required setting is named", () => {
    expect(workerSettingsProblems({}).map((p) => p.name)).toEqual(["DATABASE_URL", "HUB_RPC_URL", "LSP_OPERATOR_TOKEN", "CKB_RPC_URL", "TOKEN_KEY"]);
    expect(workerSettingsProblems({ ...base, TOKEN_KEY: "  " })).toEqual([{ name: "TOKEN_KEY", problem: "not set" }]);
  });
  test("numbers that BigInt would choke on at load are caught first", () => {
    expect(workerSettingsProblems({ ...base, HUB_MIN_FUNDS_CKB: "10k", HUB_MIN_COINS: "5", TENANT_IDLE_MS: "-1" })).toEqual([
      { name: "HUB_MIN_FUNDS_CKB", problem: "must be a whole number" },
      { name: "TENANT_IDLE_MS", problem: "must be a whole number" },
    ]);
  });
  test("token scripts must be JSON scripts; the heartbeat path absolute", () => {
    expect(workerSettingsProblems({ ...base, WBTC_TYPE_SCRIPT: "{bad" }).map((p) => p.name)).toEqual(["WBTC_TYPE_SCRIPT"]);
    // The shape jobs.ts and the web app read (Fiber's JSON: code_hash, hash_type, args), as in .env.example.
    expect(workerSettingsProblems({ ...base, RUSD_TYPE_SCRIPT: JSON.stringify({ code_hash: "0x1", hash_type: "type", args: "0x" }) })).toEqual([]);
    // A camelCase script would load, then be read as a script with no code hash: refused at start.
    expect(workerSettingsProblems({ ...base, RUSD_TYPE_SCRIPT: JSON.stringify({ codeHash: "0x1", hashType: "type", args: "0x" }) }).map((p) => p.name)).toEqual(["RUSD_TYPE_SCRIPT"]);
    expect(workerSettingsProblems({ ...base, WORKER_HEARTBEAT_FILE: "run/hb.json" }).map((p) => p.name)).toEqual(["WORKER_HEARTBEAT_FILE"]);
  });
});

describe("worker heartbeat", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  test("without a path nothing is written and nothing fails", () => {
    const hb = startHeartbeat(undefined, () => { throw new Error("should not report"); });
    hb.jobSettled(); hb.write(); hb.stop();
  });

  test("the file is written at once, then records the last finished job, and reads as live", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hb-")); dirs.push(dir);
    const path = join(dir, "nested", "worker.json");
    const hb = startHeartbeat(path, () => undefined, 20);
    expect(judgeHeartbeat(readFileSync(path, "utf8"), Date.now())).toMatchObject({ ok: false, reason: "no job has finished yet" });
    const jobs = startJobs([{ name: "j", everyMs: 10, run: async () => undefined }], () => undefined, () => hb.jobSettled());
    await sleep(60);
    await jobs.stop(); hb.stop();
    const body = JSON.parse(readFileSync(path, "utf8")) as { lastJobAt: string | null; pid: number };
    expect(body.pid).toBe(process.pid);
    expect(body.lastJobAt).not.toBeNull();
    expect(judgeHeartbeat(readFileSync(path, "utf8"), Date.now()).ok).toBe(true);
  });

  test("a failing job still counts as the scheduler being alive", async () => {
    const settled: Array<[string, boolean]> = [];
    const jobs = startJobs([{ name: "bad", everyMs: 10, run: async () => { throw new Error("x"); } }], () => undefined, (j, ok) => settled.push([j, ok]));
    await sleep(25);
    await jobs.stop();
    expect(settled[0]).toEqual(["bad", false]);
  });

  test("a write error is reported once, not on every beat", async () => {
    const reasons: string[] = [];
    const dir = mkdtempSync(join(tmpdir(), "hb-")); dirs.push(dir);
    // A path under a regular file can never be created.
    const blocker = join(dir, "file");
    startHeartbeat(blocker, () => undefined, 1_000_000).stop();
    const hb = startHeartbeat(join(blocker, "worker.json"), (r) => reasons.push(r), 5);
    await sleep(40);
    hb.stop();
    expect(reasons).toHaveLength(1);
  });
});
