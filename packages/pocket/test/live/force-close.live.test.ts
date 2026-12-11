/* eslint-disable no-console -- a live dev-chain run reports each step as it goes; it is skipped in the normal run. */
/**
 * Live, on Fiber's local dev chain (TSUNAGU_LIVE_DEV=1), audit 09 P1-1: the hub force-closes a
 * LIVE pocket's channel on its own (no recovery kit, no new device), and the pocket's own serving
 * loop answers the hub's watchtower, so its money arrives at its shutdown script. The real WASM
 * signer, the real hub with a real tenant token, the real CKB node; the arrival is read from the
 * chain, not from the hub or the pocket.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Pocket } from "../../src/runtime.js";
import { MIN_POCKET_FUNDING_SHANNONS } from "@tsunagu/core";
import { ckb, env, fixtureLock, fixtureSign, freshStores, installHost, kitKey, loadWasm, memoryApi, operator, walletLock } from "./dev-chain.js";

const LIVE = !!process.env.TSUNAGU_LIVE_DEV;
const CKB = 100_000_000n;

async function plainCapacity(lock: unknown): Promise<bigint> {
  const r = (await ckb("get_cells_capacity", [{ script: lock, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"] } }])) as { capacity: string } | null;
  return r ? BigInt(r.capacity) : 0n;
}

describe.skipIf(!LIVE)("a live pocket force-closed by the hub (live)", () => {
  // The dev chain mines only when asked (as the e2e suite's startMining does).
  let mining = false;
  let miner: Promise<void> = Promise.resolve();
  beforeAll(() => {
    mining = true;
    miner = (async () => { while (mining) { await ckb("generate_block", []).catch(() => undefined); await new Promise((r) => setTimeout(r, 1000)); } })();
  });
  afterAll(async () => { mining = false; await miner; });

  test("its serving loop signs the settlement and the money arrives at its shutdown script", async () => {
    const wasm = await loadWasm();
    // The hub can abort a funding after the wallet signed (ADR-27, "peer-added input has the local
    // funding source lock args"); nothing is spent then, and the app tries a fresh opening, as here.
    let pocket: Pocket | null = null;
    let exit = walletLock("unset");
    for (let attempt = 1; attempt <= 3 && !pocket; attempt++) {
      const api = memoryApi();
      const { signer, meta } = await freshStores(`force-close-${attempt}`);
      installHost(api, signer);
      const candidate = await Pocket.create(wasm, api, meta, { lspNodeId: env.LSP_NODE_ID as string, platformFeeBasisPoints: 100, chain: "dev", kitKey: await kitKey() });
      exit = walletLock(`force-close-${candidate.tenantId}`);
      await candidate.openChannel({ fundingShannons: MIN_POCKET_FUNDING_SHANNONS, shutdownScript: exit, fundingLockScript: await fixtureLock(), sign: fixtureSign });
      const ready = await candidate.settle(async () => ["ChannelReady", "Closed"].includes((await candidate.channel())?.state?.state_name ?? ""), 240_000);
      if (ready && (await candidate.channel())?.state?.state_name === "ChannelReady") pocket = candidate;
      else console.log(`opening attempt ${attempt} did not become ready (${(await candidate.channel())?.state?.state_name}); trying a fresh one`);
    }
    if (!pocket) throw new Error("no pocket opening became ready in three attempts");
    const channelId = pocket.channelId as string;
    const spendable = (await pocket.balance())?.spendable ?? 0n;
    const before = await plainCapacity(exit);
    console.log(`pocket ${pocket.tenantId} channel ${channelId} spendable ${spendable} exit before ${before}`);

    // The hub closes it on chain without the pocket (as it does before a TLC expires, T-4/T-5).
    await operator("shutdown_channel", [{ channel_id: channelId, force: true }]);

    // The pocket's serving loop runs; nothing else touches the channel.
    let stop = false;
    const serving = pocket.serve(() => stop);
    const stages: string[] = [];
    const deadline = Date.now() + 20 * 60_000;
    let last = null as Awaited<ReturnType<Pocket["closures"]>>[number] | null;
    while (Date.now() < deadline) {
      last = (await pocket.closures()).find((c) => c.channelId === channelId) ?? null;
      if (last && stages.at(-1) !== last.stage) { stages.push(last.stage); console.log(`stage ${last.stage} closing ${last.closingTx} arrived ${last.arrived}`); }
      if (last?.problem) console.log(`settlement problem: ${last.problem}`);
      if (last?.stage === "returned") break;
      await new Promise((r) => setTimeout(r, 3000));
    }
    stop = true;
    await serving;

    expect(last?.stage).toBe("returned");
    expect(stages).toContain("waiting");
    // The chain, not the pocket: the exit script holds what the settlement paid it.
    const after = await plainCapacity(exit);
    console.log(`exit after ${after}; proof ${last?.proofTxs.join(",")}`);
    expect(after - before).toBe(last?.arrived);
    // The pocket's free balance came home, less at most the settlement fee it paid.
    expect(last?.arrived ?? 0n).toBeGreaterThanOrEqual(spendable - CKB / 100n);
    for (const tx of last?.proofTxs ?? []) {
      const r = (await ckb("get_transaction", [tx])) as { tx_status: { status: string }; transaction: { outputs: Array<{ lock: { args: string } }> } };
      expect(r.tx_status.status).toBe("committed");
      expect(r.transaction.outputs.some((o) => o.lock.args === exit.args)).toBe(true);
    }
  }, 30 * 60_000);
});
