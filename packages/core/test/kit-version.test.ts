import { describe, expect, it } from "vitest";
import { kitVersionRefusal, MAX_KIT_VERSION_STEP } from "../src/recovery.js";

/** Audit 06, M2: a recovery kit's version only moves forward, and only by a bounded step. */
describe("recovery kit versions", () => {
  it("takes the next version, and a few ahead (saves that failed after the pocket counted them)", () => {
    expect(kitVersionRefusal(7, 8)).toBeNull();
    expect(kitVersionRefusal(7, 7 + MAX_KIT_VERSION_STEP)).toBeNull();
  });
  it("refuses an older or equal version: a stale kit never replaces a fresh one", () => {
    expect(kitVersionRefusal(7, 7)).not.toBeNull();
    expect(kitVersionRefusal(7, 3)).not.toBeNull();
  });
  it("refuses a jump that would lock out every later save (the max-int attack)", () => {
    expect(kitVersionRefusal(7, 7 + MAX_KIT_VERSION_STEP + 1)).not.toBeNull();
    expect(kitVersionRefusal(7, Number.MAX_SAFE_INTEGER)).not.toBeNull();
    expect(kitVersionRefusal(null, Number.MAX_SAFE_INTEGER)).not.toBeNull();
  });
  it("a pocket's first kit starts low", () => {
    expect(kitVersionRefusal(null, 1)).toBeNull();
    expect(kitVersionRefusal(null, MAX_KIT_VERSION_STEP)).toBeNull();
    expect(kitVersionRefusal(null, -1)).not.toBeNull();
    expect(kitVersionRefusal(null, 1.5)).not.toBeNull();
  });
});
