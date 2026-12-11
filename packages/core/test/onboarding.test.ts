import { describe, expect, test } from "vitest";
import {
  CKB_EXCHANGES, exchangeStatus, faucetRetryAt, fillableChoices, FAUCET_RETRY_MS, GUIDE_READY_SHANNONS, guideFunnel, guidePosition,
  guideShortfall, guideStepNumber, guideSteps, lightningPayHref, mayClaimFaucet, MIN_POCKET_FUNDING_SHANNONS, SHANNONS_PER_CKB,
} from "../src/index.js";

const ckb = (n: number) => BigInt(n) * SHANNONS_PER_CKB;
const wallet = { address: "ckt1qexample" };

describe("guidePosition: which step a person is on", () => {
  test("no wallet yet: the wallet step, whatever else is known", () => {
    expect(guidePosition({ wallet: null, balance: null, moneyDoneBefore: false, pocketOpen: false })).toBe("wallet");
    expect(guidePosition({ wallet: null, balance: ckb(10_000), moneyDoneBefore: true, pocketOpen: false })).toBe("wallet");
  });

  test("a wallet with too little CKB stays on the money step; enough moves to the pocket", () => {
    expect(guidePosition({ wallet, balance: 0n, moneyDoneBefore: false, pocketOpen: false })).toBe("money");
    expect(guidePosition({ wallet, balance: GUIDE_READY_SHANNONS - 1n, moneyDoneBefore: false, pocketOpen: false })).toBe("money");
    expect(guidePosition({ wallet, balance: GUIDE_READY_SHANNONS, moneyDoneBefore: false, pocketOpen: false })).toBe("pocket");
  });

  test("ready means the smallest pocket plus the wallet's change: 265 CKB", () => {
    expect(GUIDE_READY_SHANNONS).toBe(MIN_POCKET_FUNDING_SHANNONS + ckb(65));
    expect(GUIDE_READY_SHANNONS).toBe(ckb(265));
  });

  test("a balance that can't be read keeps a person where the record says they got to", () => {
    expect(guidePosition({ wallet, balance: null, moneyDoneBefore: false, pocketOpen: false })).toBe("money");
    expect(guidePosition({ wallet, balance: null, moneyDoneBefore: true, pocketOpen: false })).toBe("pocket");
  });

  test("a money step done before, but the wallet now short (spent elsewhere): back to money", () => {
    expect(guidePosition({ wallet, balance: ckb(10), moneyDoneBefore: true, pocketOpen: false })).toBe("money");
  });

  test("the dev network's test wallet goes straight to opening the pocket, whatever its balance reads", () => {
    // The audit's dead end: the shared funder's balance timed out, so the money step waited for ever.
    expect(guidePosition({ wallet, balance: null, moneyDoneBefore: false, pocketOpen: false, fundedByTestWallet: true })).toBe("pocket");
    expect(guidePosition({ wallet, balance: 0n, moneyDoneBefore: false, pocketOpen: false, fundedByTestWallet: true })).toBe("pocket");
    expect(guidePosition({ wallet, balance: null, moneyDoneBefore: false, pocketOpen: true, fundedByTestWallet: true })).toBe("done");
    expect(guidePosition({ wallet: null, balance: null, moneyDoneBefore: false, pocketOpen: false, fundedByTestWallet: true })).toBe("wallet");
  });

  test("an open pocket ends the guide, even when it was opened another way", () => {
    expect(guidePosition({ wallet: null, balance: null, moneyDoneBefore: false, pocketOpen: true })).toBe("done");
    expect(guidePosition({ wallet, balance: 0n, moneyDoneBefore: false, pocketOpen: true })).toBe("done");
  });
});

describe("step list and numbering", () => {
  test("steps before are done, the current one is current, the rest to do", () => {
    expect(guideSteps("wallet").map((s) => s.state)).toEqual(["current", "todo", "todo"]);
    expect(guideSteps("money").map((s) => s.state)).toEqual(["done", "current", "todo"]);
    expect(guideSteps("pocket").map((s) => s.state)).toEqual(["done", "done", "current"]);
    expect(guideSteps("done").map((s) => s.state)).toEqual(["done", "done", "done"]);
    expect(guideSteps("money").map((s) => s.step)).toEqual(["wallet", "money", "pocket"]);
  });

  test("step numbers are 1 to 3, none once done", () => {
    expect([guideStepNumber("wallet"), guideStepNumber("money"), guideStepNumber("pocket"), guideStepNumber("done")]).toEqual([1, 2, 3, null]);
  });
});

describe("money", () => {
  test("shortfall is what is still missing, never negative", () => {
    expect(guideShortfall(0n)).toBe(ckb(265));
    expect(guideShortfall(ckb(200))).toBe(ckb(65));
    expect(guideShortfall(ckb(10_000))).toBe(0n);
  });

  test("only the pocket sizes the wallet can fill while keeping its change are offered", () => {
    const choices = [ckb(200), ckb(500), ckb(1000)];
    expect(fillableChoices(ckb(10_000), choices)).toEqual(choices);
    expect(fillableChoices(ckb(565), choices)).toEqual([ckb(200), ckb(500)]);
    expect(fillableChoices(ckb(564), choices)).toEqual([ckb(200)]);
    expect(fillableChoices(ckb(264), choices)).toEqual([]);
    expect(fillableChoices(ckb(10_000), [ckb(100)])).toEqual([]);
  });
});

describe("the faucet is asked once per retry window", () => {
  const t0 = new Date("2026-12-09T10:00:00Z");
  test("never asked: may ask now", () => {
    expect(mayClaimFaucet(null, t0)).toBe(true);
    expect(faucetRetryAt(null, t0)).toBeNull();
  });
  test("asked a minute ago: wait until the window passes", () => {
    const now = new Date(t0.getTime() + 60_000);
    expect(mayClaimFaucet(t0, now)).toBe(false);
    expect(faucetRetryAt(t0, now)).toEqual(new Date(t0.getTime() + FAUCET_RETRY_MS));
  });
  test("asked a full window ago with nothing arrived: may ask again", () => {
    const now = new Date(t0.getTime() + FAUCET_RETRY_MS);
    expect(mayClaimFaucet(t0, now)).toBe(true);
    expect(faucetRetryAt(t0, now)).toBeNull();
  });
});

describe("guideFunnel: drop-off by step", () => {
  test("each step against the one before", () => {
    const f = guideFunnel({ signedUp: 100, started: 60, wallet: 45, money: 30, pocket: 24 });
    expect(f.map((s) => [s.key, s.n, s.lost])).toEqual([["signedUp", 100, 0], ["started", 60, 40], ["wallet", 45, 15], ["money", 30, 15], ["pocket", 24, 6]]);
    expect(f.map((s) => s.fromPrevious)).toEqual([null, 0.6, 0.75, 30 / 45, 0.8]);
  });

  test("nobody signed up: no shares, no losses", () => {
    const f = guideFunnel({ signedUp: 0, started: 0, wallet: 0, money: 0, pocket: 0 });
    expect(f.every((s) => s.n === 0 && s.lost === 0 && s.fromPrevious === null)).toBe(true);
  });

  test("a later count above an earlier one is capped, so drop-off never goes negative", () => {
    const f = guideFunnel({ signedUp: 10, started: 4, wallet: 6, money: 2, pocket: 3 });
    expect(f.map((s) => s.n)).toEqual([10, 4, 4, 2, 2]);
    expect(f.every((s) => s.lost >= 0)).toBe(true);
  });
});

describe("lightningPayHref: Pay with Lightning from the creator the person came from", () => {
  test("a creator's page or one of its subpages leads to that creator's treat checkout with Lightning chosen", () => {
    expect(lightningPayHref("/mika_draws")).toBe("/mika_draws/treat?pay=lightning");
    expect(lightningPayHref("/mika_draws/listen?b=1")).toBe("/mika_draws/treat?pay=lightning");
  });
  test("app pages, outside links and nothing give no link", () => {
    expect(lightningPayHref("/home")).toBeNull();
    expect(lightningPayHref("/pocket/add")).toBeNull();
    expect(lightningPayHref("https://evil.example/mika")).toBeNull();
    expect(lightningPayHref("//evil.example")).toBeNull();
    expect(lightningPayHref(null)).toBeNull();
    expect(lightningPayHref("/ab")).toBeNull();
  });
});

describe("where to buy CKB: the live check", () => {
  test("an exchange is trading when one of its CKB markets is fresh", () => {
    const s = exchangeStatus([{ market: { name: "Binance" }, is_stale: false }, { market: { name: "Upbit" }, is_stale: true }, { market: { name: "Upbit" }, is_stale: false }]);
    expect(s.Binance).toBe("trading");
    expect(s.Upbit).toBe("trading");
    expect(s.KuCoin).toBe("not-trading");
  });
  test("only stale markets: not trading", () => {
    const s = exchangeStatus([{ market: { name: "Gate" }, is_stale: true }]);
    expect(s.Gate).toBe("not-trading");
  });
  test("a price anomaly is still trading (Upbit's KRW and Indodax's IDR pairs are flagged often)", () => {
    const s = exchangeStatus([{ market: { name: "Upbit" }, is_anomaly: true, is_stale: false }, { market: { name: "Indodax" }, is_anomaly: true }]);
    expect([s.Upbit, s.Indodax]).toEqual(["trading", "trading"]);
  });
  test("a failed check says unknown for every exchange, never not-trading", () => {
    const s = exchangeStatus(null);
    expect(Object.values(s)).toEqual(CKB_EXCHANGES.map(() => "unknown"));
  });
  test("the market name is matched exactly (Crypto.com trades as Crypto.com Exchange)", () => {
    expect(exchangeStatus([{ market: { name: "Crypto.com Exchange" }, is_stale: false }])["Crypto.com"]).toBe("trading");
    expect(exchangeStatus([{ market: { name: "Crypto.com" }, is_stale: false }])["Crypto.com"]).toBe("not-trading");
  });
  test("every listed exchange links to its own https site", () => {
    for (const e of CKB_EXCHANGES) expect(new URL(e.url).protocol).toBe("https:");
  });
});
