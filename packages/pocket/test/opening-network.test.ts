import { ccc } from "@ckb-ccc/core";
import { describe, expect, it } from "vitest";
import { FIBER_TESTNET } from "../src/runtime.js";

describe("testnet opening network", () => {
  it("encodes Fiber's testnet FundingLock as a molecule Script with a type hash and empty args", () => {
    const hex = ccc.hexFrom(ccc.Script.from(FIBER_TESTNET.fundingLock).toBytes());
    // table Script { code_hash: Byte32, hash_type: byte, args: Bytes }: 4 header + 3 offsets, 32 + 1 + 4.
    expect(hex.length).toBe(2 + (16 + 32 + 1 + 4) * 2);
    expect(hex).toContain(FIBER_TESTNET.fundingLock.codeHash.slice(2));
    expect(ccc.Script.fromBytes(hex).hashType).toBe("type");
  });
  it("trusts a four-hour testnet epoch", () => {
    expect(FIBER_TESTNET.epochDurationMs).toBe(14_400_000);
  });
});
