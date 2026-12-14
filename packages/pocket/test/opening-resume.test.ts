import { describe, expect, test } from "vitest";
import { OPENING_RESTART_TRIES, OPENING_RESUME_BUDGET_MS, OPENING_RESUME_TRIES, OPENING_STALLED_MESSAGE, openWithResume } from "../src/host.js";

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
  test("gives up after a bounded number of tries, with a plain message", async () => {
    let calls = 0;
    await expect(openWithResume(async () => { calls++; throw new Error("retry the same request: timeout"); }, noWait)).rejects.toThrow(OPENING_STALLED_MESSAGE);
    expect(calls).toBe(OPENING_RESUME_TRIES);
  });
  test("gives up once its time budget is spent, however few tries that was", async () => {
    // Each send takes as long as the hub's own call: 30 s, then "retry the same request".
    let clock = 0, calls = 0;
    const send = async () => { calls++; clock += 30_000; throw new Error("tenant opening interrupted; retry the same request: timeout"); };
    const wait = async (ms: number) => { clock += ms; };
    const err = await openWithResume(send, wait, () => clock).catch((e: unknown) => e);
    expect((err as Error).message).toBe(OPENING_STALLED_MESSAGE);
    expect(calls).toBeLessThan(OPENING_RESUME_TRIES);
    expect(clock).toBeLessThanOrEqual(OPENING_RESUME_BUDGET_MS + 30_000);
  });
  test("the final message is not one the chain-retry loop retries again", () => {
    expect(/Failed to build unsigned funding tx|Failed to call CKB RPC|error decoding response body|timed out/i.test(OPENING_STALLED_MESSAGE)).toBe(false);
  });
  // The hub can drop an opening while the two sides are still building its funding transaction,
  // before the pocket is handed anything to sign (fnn: "stopped before unsigned external funding tx
  // was returned"), for example when another opening holds the hub coin it picked. Nothing was
  // signed or sent, so the same request is sent again as a fresh opening.
  const ABORTED = 'open_channel_with_external_funding: tenant channel opening stopped: AbortFundingWithDetail("[Channel Hash256(0xa896)] Received TxAbort from peer during state CollaboratingFundingTx(CollaboratingFundingTxFlags(AWAITING_REMOTE_TX_COLLABORATION_MSG)): Funding failed")';
  test("an opening the hub dropped before anything was signed starts again", async () => {
    let calls = 0;
    const result = await openWithResume(async () => { calls++; if (calls < 3) throw new Error(ABORTED); return "opened"; }, noWait);
    expect(result).toBe("opened");
    expect(calls).toBe(3);
  });
  test("a dropped opening is started again only a few times, then the person is told plainly", async () => {
    let calls = 0;
    await expect(openWithResume(async () => { calls++; throw new Error(ABORTED); }, noWait)).rejects.toThrow(OPENING_STALLED_MESSAGE);
    expect(calls).toBe(OPENING_RESTART_TRIES);
  });
  test("an abort after the funding transaction was signed is never restarted", async () => {
    let calls = 0;
    const late = 'tenant channel opening stopped: AbortFundingWithDetail("Received TxAbort from peer during state AwaitingTxSignatures")';
    await expect(openWithResume(async () => { calls++; throw new Error(late); }, noWait)).rejects.toThrow("AwaitingTxSignatures");
    expect(calls).toBe(1);
  });
});
