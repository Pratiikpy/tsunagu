import { describe, expect, test } from "vitest";
import { startJobs, type Job } from "../src/schedule.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("job scheduler", () => {
  test("a slow job never overlaps itself, and a failing job does not stop the others", async () => {
    let active = 0, maxActive = 0, slowRuns = 0, okRuns = 0;
    const logs: string[] = [];
    const slow: Job = { name: "slow", everyMs: 10, run: async () => { active++; maxActive = Math.max(maxActive, active); slowRuns++; await sleep(60); active--; return undefined; } };
    const failing: Job = { name: "failing", everyMs: 10, run: async () => { throw new Error("boom"); } };
    const ok: Job = { name: "ok", everyMs: 10, run: async () => { okRuns++; return { done: 1 }; } };
    const jobs = startJobs([slow, failing, ok], (level, event) => logs.push(`${level}:${event}`));
    await sleep(150);
    await jobs.stop();
    expect(maxActive).toBe(1);
    expect(slowRuns).toBeGreaterThanOrEqual(2);
    expect(okRuns).toBeGreaterThan(5);
    expect(logs).toContain("error:failing");
    expect(logs).toContain("info:ok");
  });

  test("stop waits for running jobs and no job starts afterwards", async () => {
    let runs = 0, finished = false;
    const jobs = startJobs([{ name: "j", everyMs: 5, run: async () => { runs++; await sleep(40); finished = true; return undefined; } }], () => undefined);
    await sleep(10);
    await jobs.stop();
    expect(finished).toBe(true);
    const after = runs;
    await sleep(30);
    expect(runs).toBe(after);
  });
});
