import { describe, expect, test } from "vitest";
import { grossForNet, platformFee } from "../src/money.js";
import { balances, naivePaymentCount, settledAmount, sharesRefusal, simplify, type LedgerEntry } from "../src/settle-up.js";

const ckb = (n: number) => BigInt(Math.round(n * 100)) * 1_000_000n;
const sum = (m: Map<string, bigint>) => [...m.values()].reduce((a, b) => a + b, 0n);

describe("settle-up balances", () => {
  test("an equal split: the payer is owed everyone else's share", () => {
    const b = balances(["you", "aiko", "ren"], [{ paidBy: "you", amount: ckb(30), sharedBy: ["you", "aiko", "ren"] }]);
    expect(b.get("you")).toBe(ckb(20));
    expect(b.get("aiko")).toBe(-ckb(10));
    expect(sum(b)).toBe(0n);
  });
  test("leftover shannons are assigned so every entry balances to exactly zero", () => {
    const b = balances(["a", "b", "c"], [{ paidBy: "a", amount: 100n, sharedBy: ["a", "b", "c"] }]);
    expect([b.get("a"), b.get("b"), b.get("c")]).toEqual([66n, -33n, -33n]);
    expect(sum(b)).toBe(0n);
  });
  test("a payer outside the shared group is owed the whole amount; settlements move balances to zero", () => {
    const entries: LedgerEntry[] = [{ paidBy: "mika", amount: ckb(10), sharedBy: ["aiko", "ren"] }];
    const b = balances(["aiko", "ren", "mika"], entries);
    expect(b.get("mika")).toBe(ckb(10));
    const after = balances(["aiko", "ren", "mika"], entries, [{ from: "aiko", to: "mika", amount: ckb(5) }]);
    expect(after.get("aiko")).toBe(0n);
    expect(after.get("mika")).toBe(ckb(5));
  });
});

describe("simplify", () => {
  test("the board's trip: fewer payments, and nobody's total changes", () => {
    const members = ["you", "aiko", "ren", "mika"];
    const entries: LedgerEntry[] = [
      { paidBy: "you", amount: ckb(1200), sharedBy: members },
      { paidBy: "ren", amount: ckb(2000), sharedBy: members },
      { paidBy: "mika", amount: ckb(2560), sharedBy: members },
      { paidBy: "aiko", amount: ckb(0.01), sharedBy: ["aiko"] },
    ];
    const b = balances(members, entries);
    const plan = simplify(b);
    expect(plan.length).toBeLessThanOrEqual(members.length - 1);
    expect(plan.length).toBeLessThan(naivePaymentCount(entries));
    // Applying the plan clears everyone exactly.
    const cleared = balances(members, entries, plan);
    expect([...cleared.values()].every((v) => v === 0n)).toBe(true);
  });
  test("nothing to do when everyone is even", () => {
    expect(simplify(new Map([["a", 0n], ["b", 0n]]))).toEqual([]);
  });
  test("stays exact over many random ledgers", () => {
    let seed = 7;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
    for (let round = 0; round < 200; round++) {
      const members = Array.from({ length: 2 + rand(6) }, (_, i) => `m${i}`);
      const entries: LedgerEntry[] = Array.from({ length: 1 + rand(8) }, () => ({
        paidBy: members[rand(members.length)] as string,
        amount: BigInt(1 + rand(1_000_000)),
        sharedBy: members.filter(() => rand(2) === 0).concat(members[0] as string).filter((v, i, a) => a.indexOf(v) === i),
      }));
      const b = balances(members, entries);
      expect(sum(b)).toBe(0n);
      const plan = simplify(b);
      expect(plan.length).toBeLessThanOrEqual(members.length - 1);
      expect([...balances(members, entries, plan).values()].every((v) => v === 0n)).toBe(true);
    }
  });
});


describe("covering the network fee", () => {
  test("the receiver gets at least the amount owed, from the smallest price that does it", () => {
    for (const net of [1n, 99n, 100n, 24_000_000_000n, 123_456_789n]) {
      const g = grossForNet(net, 100);
      expect(platformFee(g, 100).payeeAmount).toBeGreaterThanOrEqual(net);
      if (g > 1n) expect(platformFee(g - 1n, 100).payeeAmount).toBeLessThan(net);
    }
  });
});

describe("what a settle-up payment clears (audit 05, P3-5)", () => {
  test("the part asked for, even when rounding gives the receiver a shannon more, so the tab ends at exactly zero", () => {
    const owed = 333_333_333n;
    let delivered = 0n;
    for (const bp of [100, 250, 333, 999]) {
      delivered = platformFee(grossForNet(owed, bp), bp).payeeAmount;
      expect(delivered).toBeGreaterThanOrEqual(owed);
      const cleared = settledAmount(owed, delivered);
      expect(cleared).toBe(owed);
      const after = balances(["a", "b"], [{ paidBy: "b", amount: owed * 2n, sharedBy: ["a", "b"] }], [{ from: "a", to: "b", amount: cleared }]);
      expect(after.get("a")).toBe(0n);
      expect(after.get("b")).toBe(0n);
    }
  });
  test("never more than what actually arrived", () => {
    expect(settledAmount(100n, 99n)).toBe(99n);
  });
});

describe("exact shares (ADR-225)", () => {
  const CKB = 100_000_000n;
  test("uses exact shares when they add up, and equal shares otherwise", () => {
    const b = balances(["a", "b", "c"], [{ paidBy: "a", amount: 100n * CKB, sharedBy: ["a", "b", "c"], shares: [20n * CKB, 50n * CKB, 30n * CKB] }]);
    expect(b.get("a")).toBe(80n * CKB);
    expect(b.get("b")).toBe(-50n * CKB);
    expect(b.get("c")).toBe(-30n * CKB);
    expect([...b.values()].reduce((x, y) => x + y, 0n)).toBe(0n);
  });
  test("refuses shares that don't add up, are negative, or are all zero", () => {
    expect(sharesRefusal(10n, ["a", "b"], [5n, 5n])).toBeNull();
    expect(sharesRefusal(10n, ["a", "b"], [5n])).toMatch(/each person/);
    expect(sharesRefusal(10n, ["a", "b"], [5n, 4n])).toMatch(/less/);
    expect(sharesRefusal(10n, ["a", "b"], [6n, 5n])).toMatch(/more/);
    expect(sharesRefusal(10n, ["a", "b"], [-1n, 11n])).toMatch(/below zero/);
    expect(sharesRefusal(0n, ["a"], [0n])).toMatch(/Someone/);
  });
  test("lets a person in the list share nothing", () => {
    const b = balances(["a", "b"], [{ paidBy: "a", amount: 10n, sharedBy: ["a", "b"], shares: [0n, 10n] }]);
    expect(b.get("b")).toBe(-10n);
  });
});
