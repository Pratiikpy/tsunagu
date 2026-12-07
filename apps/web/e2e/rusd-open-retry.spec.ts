import { expect, test } from "@playwright/test";
import { TESTNET_RUSD, type Pocket } from "@tsunagu/pocket";
import { openTokenFunded, type PocketSettings } from "../lib/pocket-client";
import type { FundingSource } from "../lib/wallet";

/**
 * openTokenFunded's retry when the hub aborts a RUSD opening (commit 82b35eb). The abort seen on the
 * dev hub ("peer-added input has the local funding source lock args") can't be caused on demand, so
 * the real openTokenFunded runs here against a stand-in pocket whose token channel goes through the
 * states the hub reports: ChannelReady, Closed (the abort), or still negotiating. The pocket's own
 * permission to reopen after a Closed token channel is in packages/pocket (openTokenChannel checks
 * isClosed), and the server lets a retry through unless a RUSD channel is already ChannelReady
 * (lib/token-accept.ts refuseTokenOpening).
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

/**
 * A pocket whose token channel reports, for each opening, the given sequence of states, ending on
 * the last one. `settle` polls like the real one but gives up after a few polls instead of minutes.
 */
function fakePocket(perOpening: string[][]) {
  const openings: { tokenAmount: bigint; asset: string }[] = [];
  let polls = 0;
  const pocket = {
    async openTokenChannel(opts: { asset: { name: string }; tokenAmount: bigint }) {
      openings.push({ tokenAmount: opts.tokenAmount, asset: opts.asset.name });
      polls = 0;
    },
    async channel() {
      const states = perOpening[openings.length - 1] ?? [];
      const state = states[Math.min(polls++, states.length - 1)];
      return state ? { state: { state_name: state } } : null;
    },
    async settle(done: () => Promise<boolean>) {
      for (let i = 0; i < 6; i++) if (await done()) return true;
      return false;
    },
  };
  return { pocket: pocket as unknown as Pocket, openings };
}

test.describe("an aborted RUSD opening is tried once more", () => {
  test.beforeEach(() => { test.skip(test.info().project.name !== "phone", "no browser involved; one run"); });

  test("aborted once, then ready: opens twice and finishes without an error", async () => {
    const { pocket, openings } = fakePocket([["NegotiatingFunding", "Closed"], ["NegotiatingFunding", "AwaitingChannelReady", "ChannelReady"]]);
    const steps: string[] = [];
    await openTokenFunded(pocket, settings, 5_000_000n, (s) => steps.push(s), wallet);
    expect(openings).toEqual([{ tokenAmount: 5_000_000n, asset: "RUSD" }, { tokenAmount: 5_000_000n, asset: "RUSD" }]);
    expect(steps).toContain("The network turned that try away; trying again…");
    expect(steps.filter((s) => s === "Waiting for the network to confirm…")).toHaveLength(2);
  });

  test("aborted twice: stops after the second try and says nothing was taken", async () => {
    const { pocket, openings } = fakePocket([["Closed"], ["NegotiatingFunding", "Closed"]]);
    const steps: string[] = [];
    await expect(openTokenFunded(pocket, settings, 5_000_000n, (s) => steps.push(s), wallet))
      .rejects.toThrow("The network turned your RUSD pocket away twice. Nothing was taken; try again in a few minutes.");
    expect(openings).toHaveLength(2);
    expect(steps.filter((s) => s === "The network turned that try away; trying again…")).toHaveLength(1);
  });

  test("ready the first time: opens once and never mentions a retry", async () => {
    const { pocket, openings } = fakePocket([["NegotiatingFunding", "ChannelReady"]]);
    const steps: string[] = [];
    await openTokenFunded(pocket, settings, 2_000_000n, (s) => steps.push(s), wallet);
    expect(openings).toHaveLength(1);
    expect(steps.some((s) => /trying again/.test(s))).toBe(false);
  });

  test("still unconfirmed when the wait ends: no second opening, and the money is said to be safe", async () => {
    const { pocket, openings } = fakePocket([["NegotiatingFunding", "AwaitingChannelReady"]]);
    await expect(openTokenFunded(pocket, settings, 2_000_000n, () => undefined, wallet))
      .rejects.toThrow("The network has not confirmed your RUSD pocket yet. Your money is safe; check again in a few minutes.");
    expect(openings).toHaveLength(1);
  });
});
