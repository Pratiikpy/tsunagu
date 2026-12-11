import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { closingTransaction, recoveryOutcome, reserveTopUp, RESERVE_TOP_UP, settlementOf, type ChainScript, type CkbRpc } from "../src/recovery.js";

/**
 * A real recovery on the CKB testnet (6 Dec): the hub force-closed a lost phone's pocket with
 * commitment 0x46e9ae03…; the first step (0x5635feb1…) paid the hub's side and left a successor
 * commitment cell; the last (0x10e0e9a7…) paid the pocket's 504.94998543 CKB to its owner and left
 * nothing. Recorded from the chain, trimmed to the fields the walk reads.
 */
const fixture = JSON.parse(readFileSync(new URL("./fixtures/recovery-testnet.json", import.meta.url), "utf8")) as {
  commitment: string; destination: ChainScript;
  transactions: Record<string, { transaction: { inputs: Array<{ previous_output: { tx_hash: string; index: string } }>; outputs: Array<{ capacity: string; lock: ChainScript; type: ChainScript | null }>; outputs_data: string[] }; tx_status: { status: string } }>;
  prefixTransactions: { objects: Array<{ tx_hash: string; io_type: string; io_index: string }>; last_cursor: string };
};
const [COMMITMENT, FIRST_STEP, LAST_STEP] = Object.keys(fixture.transactions) as [string, string, string];
const HUB_PAYOUT: ChainScript = fixture.transactions[FIRST_STEP]!.transaction.outputs[1]!.lock;

/** The chain as it stood after `upTo` settlement steps (0: just the commitment). */
function chain(upTo: number, extra: { deposit?: boolean } = {}): CkbRpc {
  const known = [COMMITMENT, FIRST_STEP, LAST_STEP].slice(0, upTo + 1);
  return async (method, params) => {
    if (method === "get_transaction") {
      const hash = params[0] as string;
      if (extra.deposit && hash === "0xdeposit") {
        return { transaction: { inputs: [{ previous_output: { tx_hash: "0xelsewhere", index: "0x0" } }], outputs: [{ capacity: "0x174876e800", lock: fixture.destination, type: null }], outputs_data: ["0x"] }, tx_status: { status: "committed" } };
      }
      return known.includes(hash) ? fixture.transactions[hash] : null;
    }
    if (method === "get_transactions") {
      // The indexer lists only what is on chain: an input entry exists once its spender is.
      const objects = fixture.prefixTransactions.objects.filter((o) => known.includes(o.tx_hash));
      return { objects, last_cursor: "0x" };
    }
    throw new Error(`unexpected ${method}`);
  };
}

describe("following a force-closed channel's settlement on chain (ADR-35)", () => {
  it("is complete only after the last step, and counts what that step paid the owner", async () => {
    expect(await settlementOf(chain(0), COMMITMENT, fixture.destination, null)).toEqual({ complete: false, arrived: 0n, steps: 0, paidBy: [] });
    // After the hub's own step a successor commitment cell is still live: the pocket's share,
    // reserve included, is still on chain and needs the recovering device's signature.
    expect(await settlementOf(chain(1), COMMITMENT, fixture.destination, null)).toEqual({ complete: false, arrived: 0n, steps: 1, paidBy: [] });
    const done = await settlementOf(chain(2), COMMITMENT, fixture.destination, null);
    expect(done).toMatchObject({ complete: true, arrived: 50_494_998_543n, steps: 2 });
    // The proof the screen links: exactly the settlement step that paid the owner.
    expect(done.paidBy).toHaveLength(1);
    expect(fixture.prefixTransactions.objects.map((o) => o.tx_hash.toLowerCase())).toContain(done.paidBy[0]);
  });

  it("counts only the settlement's own payments: the hub's share went elsewhere, a deposit is not counted", async () => {
    expect((await settlementOf(chain(2), COMMITMENT, HUB_PAYOUT, null)).arrived).toBe(39_504_998_231n);
    const withDeposit = chain(2, { deposit: true });
    expect((await settlementOf(withDeposit, COMMITMENT, fixture.destination, null)).arrived).toBe(50_494_998_543n);
  });

  it("a commitment that is not on chain yet is not complete", async () => {
    const empty: CkbRpc = async (method) => (method === "get_transactions" ? { objects: [], last_cursor: "0x" } : null);
    expect(await settlementOf(empty, COMMITMENT, fixture.destination, null)).toEqual({ complete: false, arrived: 0n, steps: 0, paidBy: [] });
  });

  it("a mutual close (more than one output) settles at once", async () => {
    const close = { inputs: [{ previous_output: { tx_hash: "0xfunding", index: "0x0" } }], outputs: [
      { capacity: "0x2540be400", lock: fixture.destination, type: null }, { capacity: "0x2540be400", lock: HUB_PAYOUT, type: null }], outputs_data: ["0x", "0x"] };
    const rpc: CkbRpc = async (method) => (method === "get_transaction" ? { transaction: close, tx_status: { status: "committed" } } : { objects: [], last_cursor: "0x" });
    expect(await settlementOf(rpc, "0xclose", fixture.destination, null)).toEqual({ complete: true, arrived: 10_000_000_000n, steps: 0, paidBy: ["0xclose"] });
  });

  it("an unrelated transaction under the same lock prefix that spends nothing of the channel is ignored", async () => {
    const decoy = { inputs: [{ previous_output: { tx_hash: "0xelsewhere", index: "0x1" } }], outputs: [{ capacity: "0x174876e800", lock: fixture.destination, type: null }], outputs_data: ["0x"] };
    const base = chain(1);
    const rpc: CkbRpc = async (method, params) => {
      if (method === "get_transaction" && params[0] === "0xdecoy") return { transaction: decoy, tx_status: { status: "committed" } };
      const r = await base(method, params);
      if (method === "get_transactions") return { ...(r as object), objects: [...(r as { objects: unknown[] }).objects, { tx_hash: "0xdecoy", io_type: "input", io_index: "0x0" }] };
      return r;
    };
    expect(await settlementOf(rpc, COMMITMENT, fixture.destination, null)).toEqual({ complete: false, arrived: 0n, steps: 1, paidBy: [] });
  });
});

describe("when a recovered channel is finished", () => {
  const balance = 40_495_000_000n;
  const allowance = 1_000_000n;

  it("never before the settlement is complete, however much has arrived or however long ago a hold expired", () => {
    // (a) nothing free and nothing held, close confirmed: the pocket's reserve is still on chain.
    expect(recoveryOutcome({ complete: false, arrived: 0n, steps: 0 }, 0n, allowance).finished).toBe(false);
    // (b, c) the free balance, or balance plus a small returned hold, arrived before the last step.
    expect(recoveryOutcome({ complete: false, arrived: balance, steps: 1 }, balance, allowance).finished).toBe(false);
    expect(recoveryOutcome({ complete: false, arrived: balance + 1_200_000_000n, steps: 2 }, balance, allowance).finished).toBe(false);
  });

  it("finishes once the settlement is complete, with the free balance there (less the fee)", () => {
    expect(recoveryOutcome({ complete: true, arrived: 50_494_998_543n, steps: 2 }, balance, allowance)).toEqual({ finished: true, short: false });
    expect(recoveryOutcome({ complete: true, arrived: balance - allowance, steps: 2 }, balance, allowance)).toEqual({ finished: true, short: false });
    // A pocket with nothing free gets its reserve back and is done.
    expect(recoveryOutcome({ complete: true, arrived: 9_800_000_000n, steps: 2 }, 0n, allowance)).toEqual({ finished: true, short: false });
  });

  it("a complete settlement that paid less than the free balance is finished and says so", () => {
    expect(recoveryOutcome({ complete: true, arrived: 0n, steps: 1 }, balance, allowance)).toEqual({ finished: true, short: true });
    // A token arrives whole: no allowance.
    expect(recoveryOutcome({ complete: true, arrived: 4_999n, steps: 1 }, 5_000n, 0n)).toEqual({ finished: true, short: true });
  });
});

describe("topping up the old pocket's fee reserve", () => {
  it("asks for 100 CKB, or what the reserve is short rounded up to whole CKB when that is more", () => {
    expect(reserveTopUp("settlement needs the pocket's CKB reserve: a timed-out payment can only be claimed with a second input")).toBe(RESERVE_TOP_UP);
    expect(reserveTopUp("the pocket's CKB reserve is 4000000000 shannons short")).toBe(RESERVE_TOP_UP);
    expect(reserveTopUp("the pocket's CKB reserve is 15000000001 shannons short")).toBe(15_100_000_000n);
  });
});

describe("finding the transaction that closed a channel, from the chain", () => {
  const FUNDING = "0x" + "ab".repeat(32);
  const fundingLock: ChainScript = { code_hash: "0x" + "11".repeat(32), hash_type: "type", args: "0x" + "22".repeat(20) };
  // Fiber's packed out point: the funding hash, then index 1 as 4 bytes little-endian.
  const outpoint = FUNDING + "01000000";
  const chainWith = (spent: boolean): CkbRpc => async (method, params) => {
    if (method === "get_transaction" && params[0] === FUNDING) {
      return { transaction: { inputs: [], outputs: [{ capacity: "0x1", lock: HUB_PAYOUT, type: null }, { capacity: "0x1", lock: fundingLock, type: null }], outputs_data: ["0x", "0x"] }, tx_status: { status: "committed" } };
    }
    if (method === "get_transaction" && params[0] === COMMITMENT) return { ...fixture.transactions[COMMITMENT], transaction: { ...fixture.transactions[COMMITMENT]!.transaction, inputs: [{ previous_output: { tx_hash: FUNDING, index: "0x1" } }] } };
    if (method === "get_transaction" && params[0] === "0xother") return { transaction: { inputs: [{ previous_output: { tx_hash: FUNDING, index: "0x0" } }], outputs: [], outputs_data: [] }, tx_status: { status: "committed" } };
    if (method === "get_transactions") return { objects: [{ tx_hash: FUNDING, io_type: "output", io_index: "0x1" }, { tx_hash: "0xother", io_type: "input", io_index: "0x0" }, ...(spent ? [{ tx_hash: COMMITMENT, io_type: "input", io_index: "0x0" }] : [])], last_cursor: "0x" };
    return null;
  };
  it("names the transaction that spent the funding cell, and nothing while it is unspent", async () => {
    expect(await closingTransaction(chainWith(true), outpoint)).toBe(COMMITMENT);
    expect(await closingTransaction(chainWith(false), outpoint)).toBeNull();
    expect(await closingTransaction(chainWith(true), "0x1234")).toBeNull();
  });
});
