import { describe, expect, it } from "vitest";
import { isPristineDraft, withUnsavedMark } from "../lib/block-draft";

describe("a block nobody has saved yet", () => {
  const fresh = withUnsavedMark({ amounts: ["100000000"], anyAmount: true });
  it("is a draft still carrying the mark it was made with", () => {
    expect(isPristineDraft({ status: "draft", config: fresh, hasMedia: false })).toBe(true);
  });
  it("keeps the block's own settings beside the mark", () => {
    expect(fresh).toMatchObject({ amounts: ["100000000"], anyAmount: true, unsaved: true });
  });
  it("stops being pristine once saved (the mark is gone), published, hidden, or given a file", () => {
    expect(isPristineDraft({ status: "draft", config: { amounts: ["100000000"] }, hasMedia: false })).toBe(false);
    expect(isPristineDraft({ status: "live", config: fresh, hasMedia: false })).toBe(false);
    expect(isPristineDraft({ status: "hidden", config: fresh, hasMedia: false })).toBe(false);
    expect(isPristineDraft({ status: "draft", config: fresh, hasMedia: true })).toBe(false);
    expect(isPristineDraft({ status: "draft", config: null, hasMedia: false })).toBe(false);
  });
});
