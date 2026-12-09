import { expect, test } from "@playwright/test";
import { TESTNET_RUSD, type Pocket } from "@tsunagu/pocket";
import { openTokenFunded, type PocketSettings } from "../lib/pocket-client";
import type { FundingSource } from "../lib/wallet";

/**
 * openTokenFunded's retry when the hub aborts a RUSD opening (ADR-27). The abort seen on the dev hub
 * ("peer-added input has the local funding source lock args") is a race inside Fiber and can't be
 * caused on demand, so the real openTokenFunded runs here against a stand-in pocket and a stand-in
 * `/api/pocket/opening/[channel]`. As on the real hub, the pocket's own half of an aborted opening
 * stays in its funding state; only the hub's record says the opening failed. The pocket's own rule
 * for replacing a failed opening is tested in packages/pocket (token-runtime.test.ts), and the
 * server lets a retry through unless a RUSD channel is already ChannelReady (lib/token-accept.ts).
 */

const settings: PocketSettings = {
  lspNodeId: "0x02" + "11".repeat(32), platformFeeBasisPoints: 100, devChain: false, network: "testnet", testWallet: false,
  rusd: TESTNET_RUSD.typeScript,
};

const wallet: FundingSource = {
  fundingLockScript: { code_hash: "0x" + "22".repeat(32), hash_type: "type", args: "0x" },
  shutdownScript: { code_hash: "0x" + "22".repeat(32), hash_type: "type", args: "0x" },
  sign: async () => ({ signed_funding_tx: {} }),
  payTo: async () => "0x" + "33".repeat(32),
};

const RETRY = "The network didn't take that one. Trying again…";
const WAITING = "Waiting for the network to confirm…";
const channelId = (n: number) => `0x${n.toString(16).padStart(64, "0")}`;

interface Opening { tokenAmount: bigint; asset: string; replacing: string | null }

/**
 * A pocket whose n-th token opening reports `perOpening[n].states` in turn (ending on the last) and
 * whose hub record says failed when `perOpening[n].hubFailed`. `settle` polls like the real one but
 * gives up after a few polls instead of minutes.
 */
function fakePocket(perOpening: Array<{ states: string[]; hubFailed?: boolean }>) {
  const openings: Opening[] = [];
  let polls = 0;
  const current = () => perOpening[openings.length - 1];
  const pocket = {
    get tokenChannelId() { return openings.length ? channelId(openings.length) : null; },
    tokenChannelIdOf() { return openings.length ? channelId(openings.length) : null; },
    async fillLightningPool() { /* RUSD pockets have no Lightning pool to fill */ },
    async openTokenChannel(opts: { asset: { name: string }; tokenAmount: bigint; replacingFailedOpening?: string }) {
      openings.push({ tokenAmount: opts.tokenAmount, asset: opts.asset.name, replacing: opts.replacingFailedOpening ?? null });
      polls = 0;
    },
    async channel() {
      const states = current()?.states ?? [];
      const state = states[Math.min(polls++, states.length - 1)];
      return state ? { state: { state_name: state } } : null;
    },
    async settle(done: () => Promise<boolean>) {
      for (let i = 0; i < 6; i++) if (await done()) return true;
      return false;
    },
  };
  const hubFetch = async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const asked = url.split("/").pop();
    const n = perOpening.findIndex((_, i) => channelId(i + 1) === asked);
    return Response.json({ failed: n >= 0 && Boolean(perOpening[n].hubFailed) && polls > 1 });
  };
  return { pocket: pocket as unknown as Pocket, openings, hubFetch };
}

test.describe("an aborted RUSD opening is tried again", () => {
  const realFetch = globalThis.fetch;
  test.beforeEach(() => { test.skip(test.info().project.name !== "phone", "no browser involved; one run"); });
  test.afterEach(() => { globalThis.fetch = realFetch; });

  test("the hub records the opening as failed while the pocket's half waits: reopens in its place and finishes", async () => {
    const { pocket, openings, hubFetch } = fakePocket([
      { states: ["NegotiatingFunding", "AwaitingTxSignatures"], hubFailed: true },
      { states: ["NegotiatingFunding", "AwaitingChannelReady", "ChannelReady"] },
    ]);
    globalThis.fetch = hubFetch as typeof fetch;
    const steps: string[] = [];
    await openTokenFunded(pocket, settings, 5_000_000n, (s) => steps.push(s), wallet);
    expect(openings).toEqual([
      { tokenAmount: 5_000_000n, asset: "RUSD", replacing: null },
      { tokenAmount: 5_000_000n, asset: "RUSD", replacing: channelId(1) },
    ]);
    expect(steps.filter((s) => s === RETRY)).toHaveLength(1);
    expect(steps.filter((s) => s === WAITING)).toHaveLength(2);
  });

  test("a pocket half that reads Closed also counts as aborted", async () => {
    const { pocket, openings } = fakePocket([{ states: ["NegotiatingFunding", "Closed"] }, { states: ["ChannelReady"] }]);
    await openTokenFunded(pocket, settings, 5_000_000n, () => undefined, wallet);
    expect(openings.map((o) => o.replacing)).toEqual([null, channelId(1)]);
  });

  test("aborted three times: stops after the third try and says nothing was taken", async () => {
    const failed = { states: ["NegotiatingFunding", "AwaitingTxSignatures"], hubFailed: true };
    const { pocket, openings, hubFetch } = fakePocket([failed, failed, failed]);
    globalThis.fetch = hubFetch as typeof fetch;
    const steps: string[] = [];
    await expect(openTokenFunded(pocket, settings, 5_000_000n, (s) => steps.push(s), wallet))
      .rejects.toThrow("The network didn't accept your RUSD pocket. Nothing was taken; try again in a few minutes.");
    expect(openings.map((o) => o.replacing)).toEqual([null, channelId(1), channelId(2)]);
    expect(steps.filter((s) => s === RETRY)).toHaveLength(2);
  });

  test("ready the first time: opens once and never mentions a retry", async () => {
    const { pocket, openings } = fakePocket([{ states: ["NegotiatingFunding", "ChannelReady"] }]);
    const steps: string[] = [];
    await openTokenFunded(pocket, settings, 2_000_000n, (s) => steps.push(s), wallet);
    expect(openings).toHaveLength(1);
    expect(steps.some((s) => /trying again/i.test(s))).toBe(false);
  });

  test("still unconfirmed when the wait ends and the hub records no failure: no second opening, and the money is said to be safe", async () => {
    const { pocket, openings, hubFetch } = fakePocket([{ states: ["NegotiatingFunding", "AwaitingChannelReady"] }]);
    globalThis.fetch = hubFetch as typeof fetch;
    await expect(openTokenFunded(pocket, settings, 2_000_000n, () => undefined, wallet))
      .rejects.toThrow("The network has not confirmed your RUSD pocket yet. Your money is safe; check again in a few minutes.");
    expect(openings).toHaveLength(1);
  });
});
