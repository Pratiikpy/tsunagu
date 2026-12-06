import { describe, expect, test } from "vitest";
import { KitTooOldError, parseKitPayload } from "../src/recovery.js";

const lock = { code_hash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8", hash_type: "type", args: "0x01" };

describe("recovery kit payload", () => {
  test("a v2 kit carries the channel and the user's own exit address", () => {
    const p = parseKitPayload(JSON.stringify({ v: 2, kit: "{\"v\":1}", exit: { channelId: "0xabc", local: lock, remote: {} } }));
    expect(p).toEqual({ kit: "{\"v\":1}", channelId: "0xabc", destination: lock });
  });
  test("an older kit (no exit inside) is refused with a way forward, not guessed", () => {
    expect(() => parseKitPayload(JSON.stringify({ v: 1, root: "00", store: "", state: {} }))).toThrow(KitTooOldError);
  });
  test("a kit from before the pocket had money says there is nothing to recover", () => {
    expect(() => parseKitPayload(JSON.stringify({ v: 2, kit: "{}", exit: null }))).toThrow(/nothing was ever put in it/);
  });
});
