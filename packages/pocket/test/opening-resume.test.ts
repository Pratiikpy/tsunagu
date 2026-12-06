import { describe, expect, test } from "vitest";
import { OPENING_RESUME_TRIES, openWithResume } from "../src/host.js";

const noWait = async () => undefined;

describe("resuming an interrupted opening", () => {
  test("resends the same request while the hub says to, then returns its answer", async () => {
    let calls = 0;
    const result = await openWithResume(async () => {
      calls++;
      if (calls < 3) throw new Error("open_channel_with_external_funding: tenant opening interrupted; retry the same request: timeout");
      return "opened";
    }, noWait);
    expect(result).toBe("opened");
    expect(calls).toBe(3);
  });
  test("any other failure is not retried", async () => {
    let calls = 0;
    await expect(openWithResume(async () => { calls++; throw new Error("capacity not enough"); }, noWait)).rejects.toThrow("capacity not enough");
    expect(calls).toBe(1);
  });
  test("gives up after a bounded number of tries", async () => {
    let calls = 0;
    await expect(openWithResume(async () => { calls++; throw new Error("retry the same request: timeout"); }, noWait)).rejects.toThrow();
    expect(calls).toBe(OPENING_RESUME_TRIES);
  });
});
