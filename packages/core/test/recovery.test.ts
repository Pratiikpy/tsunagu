import { describe, expect, it } from "vitest";
import { HELD_SETTLE_GRACE_MS, recoveryFinished } from "../src/recovery.js";

const base = { balance: 404_950_000_00n, held: 0n, feeAllowance: 1_000_000n, sideSettled: false };
const now = Date.UTC(2026, 11, 7);

describe("when a recovered channel is finished", () => {
  it("is not finished before the balance is on chain", () => {
    expect(recoveryFinished({ ...base, arrived: 0n, sideSettled: true }, now)).toBe(false);
    expect(recoveryFinished({ ...base, arrived: 404_900_000_00n, sideSettled: true }, now)).toBe(false); // 0.05 CKB short: more than a fee
  });
  it("with nothing held, finishes once the balance arrived, even if the pocket's flag never clears (testnet, 7 Dec)", () => {
    expect(recoveryFinished({ ...base, arrived: 504_949_985_43n }, now)).toBe(true);
    expect(recoveryFinished({ ...base, arrived: 404_949_000_00n }, now)).toBe(true); // less the settlement fee
  });
  it("with money held, waits for the pocket's side, the held money, or the hold's grace", () => {
    const held = { ...base, held: 12_000_000_00n, heldUntil: now + 3_600_000, arrived: 404_950_000_00n };
    expect(recoveryFinished(held, now)).toBe(false);
    expect(recoveryFinished({ ...held, sideSettled: true }, now)).toBe(true);
    expect(recoveryFinished({ ...held, arrived: 416_949_500_00n }, now)).toBe(true);
    expect(recoveryFinished(held, held.heldUntil + HELD_SETTLE_GRACE_MS + 1)).toBe(true);
    expect(recoveryFinished(held, held.heldUntil + HELD_SETTLE_GRACE_MS - 1)).toBe(false);
  });
  it("a token arrives whole: no fee allowance", () => {
    expect(recoveryFinished({ ...base, feeAllowance: 0n, balance: 5_000n, arrived: 4_999n }, now)).toBe(false);
    expect(recoveryFinished({ ...base, feeAllowance: 0n, balance: 5_000n, arrived: 5_000n }, now)).toBe(true);
  });
});
