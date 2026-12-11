import { describe, expect, it } from "vitest";
import {
  decodeKeepsakeContent, encodeKeepsakeContent, keepsakeCapacity, keepsakeChallengeMessage, keepsakeChallengeProblem,
  keepsakeItemDescriptor, keepsakeProportionate, keepsakeReceiptProblem, paidInShannons, KEEPSAKE_CONTENT_TYPE, parseKeepsakeChallenge, sha256Hex, sporeOccupiedBytes,
  type KeepsakeReceipt,
} from "../src/keepsake.js";

const unlock: KeepsakeReceipt = {
  kind: "unlock", paidAt: new Date("2026-12-09T10:00:00Z"), asset: "ckb", amount: 300_000_000n,
  paymentHash: `0x${"ab".repeat(32)}`, itemHash: `0x${"cd".repeat(32)}`, slug: "Ab3_-x9QzK1w",
};

describe("keepsake content", () => {
  it("round-trips an unlock receipt in 89 bytes, with the receipt number as raw bytes", () => {
    const bytes = encodeKeepsakeContent(unlock);
    expect(bytes.length).toBe(89);
    expect(bytes[79]).toBe(0x80 | 9);
    expect(decodeKeepsakeContent(bytes)).toEqual(unlock);
  });

  it("round-trips a membership and a limited edition with their own fields", () => {
    const membership = { ...unlock, kind: "membership" as const, validUntil: new Date("2027-01-09T10:00:00Z") };
    expect(decodeKeepsakeContent(encodeKeepsakeContent(membership))).toEqual(membership);
    const edition = { ...unlock, kind: "edition" as const, asset: "rusd" as const, edition: { first: 3, of: 10, quantity: 2 } };
    const bytes = encodeKeepsakeContent(edition);
    expect(bytes.length).toBe(99);
    expect(decodeKeepsakeContent(bytes)).toEqual(edition);
  });

  it("keeps a receipt number that isn't whole base64url groups as text", () => {
    const r = { ...unlock, slug: "abcdefg" };
    const bytes = encodeKeepsakeContent(r);
    expect(bytes[79]).toBe(7);
    expect(decodeKeepsakeContent(bytes)?.slug).toBe("abcdefg");
  });

  it("refuses what it cannot represent", () => {
    expect(keepsakeReceiptProblem({ ...unlock, amount: 0n })).toMatch(/amount/);
    expect(keepsakeReceiptProblem({ ...unlock, amount: 1n << 64n })).toMatch(/amount/);
    expect(keepsakeReceiptProblem({ ...unlock, paymentHash: "0x12" })).toMatch(/payment hash/);
    expect(keepsakeReceiptProblem({ ...unlock, paymentHash: `0x${"AB".repeat(32)}` })).toMatch(/payment hash/);
    expect(keepsakeReceiptProblem({ ...unlock, slug: "bad slug!" })).toMatch(/receipt number/);
    expect(keepsakeReceiptProblem({ ...unlock, kind: "membership" })).toMatch(/paid-until/);
    expect(keepsakeReceiptProblem({ ...unlock, kind: "edition", edition: { first: 10, of: 10, quantity: 2 } })).toMatch(/edition/);
    expect(() => encodeKeepsakeContent({ ...unlock, amount: -1n })).toThrow();
  });

  it("reads nothing from bytes that aren't a version 1 receipt", () => {
    const bytes = encodeKeepsakeContent(unlock);
    expect(decodeKeepsakeContent(bytes.subarray(0, 88))).toBeNull();
    expect(decodeKeepsakeContent(Uint8Array.from([2, ...bytes.subarray(1)]))).toBeNull();
    expect(decodeKeepsakeContent(Uint8Array.from([1, 9, ...bytes.subarray(2)]))).toBeNull();
    expect(decodeKeepsakeContent(new TextEncoder().encode(JSON.stringify({ v: 1 })))).toBeNull();
  });
});

describe("keepsake capacity", () => {
  it("matches what the dev chain measured for the spike's JSON receipts", () => {
    // research/spore-spike: a 279-byte application/json receipt locked 481 CKB, a 172-byte one 374.
    expect(sporeOccupiedBytes({ lockArgsBytes: 20, contentTypeBytes: 16, contentBytes: 279, inCluster: true })).toBe(481);
    expect(sporeOccupiedBytes({ lockArgsBytes: 20, contentTypeBytes: 16, contentBytes: 172, inCluster: true })).toBe(374);
  });

  it("locks about 300 CKB for a compact receipt, plus one CKB of margin", () => {
    const content = encodeKeepsakeContent(unlock).length;
    const typeBytes = KEEPSAKE_CONTENT_TYPE.length;
    expect(keepsakeCapacity(20, content)).toBe(BigInt(186 + typeBytes + content + 1) * 100_000_000n);
    expect(keepsakeCapacity(20, content)).toBe(303n * 100_000_000n);
    // A JoyID lock has 22 bytes of args.
    expect(keepsakeCapacity(22, content) - keepsakeCapacity(20, content)).toBe(200_000_000n);
  });
});

describe("keepsake item hash", () => {
  it("is the SHA-256 of a descriptor anyone can rebuild", async () => {
    const d = keepsakeItemDescriptor({ kind: "unlock", blockId: "0193a0c4-0000-7000-8000-000000000001", title: " Notes ", assetId: "a1" });
    expect(d).toBe("tsunagu-item/1\nunlock\n0193a0c4-0000-7000-8000-000000000001\nNotes\nfile:a1");
    expect(await sha256Hex("abc")).toBe("0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const e = keepsakeItemDescriptor({ kind: "edition", blockId: "b", title: "Print", edition: { first: 3, of: 10, quantity: 2 } });
    expect(e.endsWith("edition:3+2/10")).toBe(true);
  });
});

describe("keepsake holder challenge", () => {
  const c = { keepsakeId: "0193a0c4-0000-7000-8000-000000000001", sporeId: `0x${"11".repeat(32)}`, nonce: "n0nce-n0nce-n0nce-n0nce", expiresAt: new Date("2026-12-09T10:05:00.000Z") };
  const message = keepsakeChallengeMessage(c);
  const issued = { keepsakeId: c.keepsakeId, sporeId: c.sporeId, message, expiresAt: c.expiresAt, usedAt: null };
  const before = new Date("2026-12-09T10:01:00Z");

  it("parses exactly what it wrote", () => {
    expect(parseKeepsakeChallenge(message)).toEqual(c);
  });

  it("accepts a fresh, unused challenge it issued", () => {
    expect(keepsakeChallengeProblem(message, issued, before)).toBeNull();
  });

  it("refuses an expired, reused, altered, foreign or unissued challenge", () => {
    expect(keepsakeChallengeProblem(message, issued, new Date("2026-12-09T10:05:00Z"))).toMatch(/expired/);
    expect(keepsakeChallengeProblem(message, { ...issued, usedAt: before }, before)).toMatch(/already used/);
    expect(keepsakeChallengeProblem(message.replace("n0nce-n0nce", "other-n0nce"), issued, before)).toMatch(/didn't ask/);
    expect(keepsakeChallengeProblem(message, null, before)).toMatch(/didn't ask/);
    expect(keepsakeChallengeProblem(`${message}\nextra:1`, issued, before)).toMatch(/isn't a keepsake challenge/);
    expect(keepsakeChallengeProblem("hello", issued, before)).toMatch(/isn't a keepsake challenge/);
    const other = keepsakeChallengeMessage({ ...c, sporeId: `0x${"22".repeat(32)}` });
    expect(keepsakeChallengeProblem(other, { ...issued, message: other }, before)).toMatch(/another keepsake/);
  });
});

describe("keepsake proportionality (ADR-174)", () => {
  const ckb = (n: number) => BigInt(n) * 100_000_000n;
  it("refuses a 303 CKB lock for a 3 CKB unlock", () => {
    expect(keepsakeProportionate(ckb(303), ckb(3))).toBe(false);
  });
  it("offers it when the price covers the lock", () => {
    expect(keepsakeProportionate(ckb(303), ckb(303))).toBe(true);
    expect(keepsakeProportionate(ckb(303), ckb(3000))).toBe(true);
  });
  it("never offers it without a price in CKB", () => {
    expect(keepsakeProportionate(ckb(1), null)).toBe(false);
  });
  it("converts RUSD at the dollar's CKB rate", () => {
    // $5 at $0.0015 a CKB is 3,333.33… CKB.
    const paid = paidInShannons(500_000_000n, "rusd", { usdPerCkb: 0.0015, usdPerBtc: null });
    expect(paid).toBe(333_333_333_333n);
  });
  it("converts wBTC sats through both rates", () => {
    // 10,000 sats at $100,000 a bitcoin is $10, at $0.002 a CKB is 5,000 CKB.
    expect(paidInShannons(10_000n, "wbtc", { usdPerCkb: 0.002, usdPerBtc: 100_000 })).toBe(ckb(5000));
  });
  it("gives null without the rates it needs", () => {
    expect(paidInShannons(1n, "rusd", { usdPerCkb: null, usdPerBtc: null })).toBeNull();
    expect(paidInShannons(1n, "wbtc", { usdPerCkb: 0.002, usdPerBtc: null })).toBeNull();
    expect(paidInShannons(7n, "ckb", { usdPerCkb: null, usdPerBtc: null })).toBe(7n);
  });
});
