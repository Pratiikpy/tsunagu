import { describe, expect, test } from "vitest";
import { grossForNet, platformFee } from "../src/money.js";
import { balances, expenseChangeRefusal, netThatFits, settleAmountRefusal } from "../src/settle-up.js";
import { safeReturnTo } from "../src/return-to.js";

const ckb = (n: number) => BigInt(Math.round(n * 100)) * 1_000_000n;

describe("paying a settle-up debt in parts (QA area E, finding 1)", () => {
  test("any amount up to what is owed is accepted; nothing above it, nothing at or below zero", () => {
    expect(settleAmountRefusal(ckb(398.98), ckb(379.25))).toBeNull();
    expect(settleAmountRefusal(ckb(398.98), ckb(398.98))).toBeNull();
    expect(settleAmountRefusal(ckb(398.98), ckb(398.99))).toMatch(/more than you owe/);
    expect(settleAmountRefusal(ckb(398.98), 0n)).toMatch(/more than 0/);
    expect(settleAmountRefusal(ckb(398.98), -1n)).toMatch(/more than 0/);
  });
  test("two parts clear the debt exactly: the tab counts each part paid to the shannon", () => {
    const owed = ckb(395);
    const entries = [{ paidBy: "a", amount: ckb(1185), sharedBy: ["a", "b", "c"] }];
    const first = ckb(379.25);
    const after1 = balances(["a", "b", "c"], entries, [{ from: "b", to: "a", amount: first }]);
    expect(after1.get("b")).toBe(-(owed - first));
    const after2 = balances(["a", "b", "c"], entries, [{ from: "b", to: "a", amount: first }, { from: "b", to: "a", amount: owed - first }]);
    expect(after2.get("b")).toBe(0n);
  });
  test("what fits a pocket: the largest debt part whose payment, fee included, the pocket can send", () => {
    for (const have of [ckb(340), 1n, 101n, ckb(0.01) + 7n, 123_456_789n]) {
      const net = netThatFits(have, 100);
      if (net > 0n) expect(grossForNet(net, 100)).toBeLessThanOrEqual(have);
      expect(grossForNet(net + 1n, 100)).toBeGreaterThan(have);
    }
    expect(netThatFits(ckb(340), 100)).toBe(platformFee(ckb(340), 100).payeeAmount);
    expect(netThatFits(0n, 100)).toBe(0n);
  });
});

describe("correcting an expense (QA area E, finding 5)", () => {
  const added = new Date("2026-12-08T10:00:00Z");
  test("the person who added it may change it while nothing has been paid since", () => {
    expect(expenseChangeRefusal({ createdBy: "me", createdAt: added }, "me", [])).toBeNull();
    expect(expenseChangeRefusal({ createdBy: "me", createdAt: added }, "me", [{ at: new Date("2026-12-08T09:00:00Z"), status: "paid" }])).toBeNull();
    expect(expenseChangeRefusal({ createdBy: "me", createdAt: added }, "me", [{ at: new Date("2026-12-08T11:00:00Z"), status: "failed" }])).toBeNull();
  });
  test("no one else may change it", () => {
    expect(expenseChangeRefusal({ createdBy: "me", createdAt: added }, "you", [])).toMatch(/Only the person who added/);
  });
  test("a payment on its way, or one paid after it was added, locks it", () => {
    expect(expenseChangeRefusal({ createdBy: "me", createdAt: added }, "me", [{ at: new Date("2026-12-08T09:00:00Z"), status: "paying" }])).toMatch(/on its way/);
    expect(expenseChangeRefusal({ createdBy: "me", createdAt: added }, "me", [{ at: new Date("2026-12-08T11:00:00Z"), status: "paid" }])).toMatch(/paid toward this tab/);
  });
});

describe("where to go back to after signing in or up (QA area E, finding 6)", () => {
  test("only this site's own paths", () => {
    expect(safeReturnTo("/settle/join/abcdefghijklmnop")).toBe("/settle/join/abcdefghijklmnop");
    expect(safeReturnTo("/aiko/shop?b=1")).toBe("/aiko/shop?b=1");
    for (const bad of ["https://evil.example/", "//evil.example", "/\\evil.example", "javascript:alert(1)", "settle", "", null, undefined, 5, `/${"a".repeat(300)}`, "/a b", "/x\n"]) {
      expect(safeReturnTo(bad)).toBeNull();
    }
  });
});
