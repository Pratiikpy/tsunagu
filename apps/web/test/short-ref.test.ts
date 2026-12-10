import { describe, expect, it } from "vitest";
import { resolveRefAmong, shortRefAmong } from "../lib/short-ref-core";

const ids = [
  "01a25db3-78d1-7c41-9a10-0b6f1e2d3c4a",
  "01a25db3-78d1-7c41-9a10-0b6f1e2d3c4b",
  "01a25db3-78d2-7000-8000-000000000001",
];

describe("short references for shared links", () => {
  it("are seven characters from a link-safe alphabet, and stable", () => {
    const ref = shortRefAmong(ids[0]!, ids);
    expect(ref).toMatch(/^[0-9a-hjkmnp-tv-z]{7}$/);
    expect(shortRefAmong(ids[0]!, ids)).toBe(ref);
  });
  it("differ for ids that differ only in their last character", () => {
    expect(shortRefAmong(ids[0]!, ids)).not.toBe(shortRefAmong(ids[1]!, ids));
  });
  it("resolve back to their own id among the creator's ids", () => {
    for (const id of ids) expect(resolveRefAmong(shortRefAmong(id, ids), ids)).toBe(id);
  });
  it("let a full id through unchanged, in any case", () => {
    expect(resolveRefAmong(ids[2]!.toUpperCase(), ids)).toBe(ids[2]);
  });
  it("name nothing for junk, the wrong alphabet, or a reference to someone else's id", () => {
    expect(resolveRefAmong("zzzzzzz", ids)).toBeNull();
    expect(resolveRefAmong("ilou!!!", ids)).toBeNull();
    expect(resolveRefAmong("", ids)).toBeNull();
    const elsewhere = shortRefAmong("01a25db3-0000-7000-8000-00000000ffff", ["01a25db3-0000-7000-8000-00000000ffff"]);
    expect(resolveRefAmong(elsewhere, ids)).toBeNull();
  });
  it("stay unique and resolvable when two of her ids' references start alike", () => {
    // Two ids whose references share their first four characters: each still resolves to itself.
    const pool = Array.from({ length: 4000 }, (_, i) => `00000000-0000-7000-8000-${i.toString(16).padStart(12, "0")}`);
    const seen = new Map<string, string>();
    let pair: [string, string] | null = null;
    for (const id of pool) {
      const head = shortRefAmong(id, [id]).slice(0, 4);
      const other = seen.get(head);
      if (other) { pair = [other, id]; break; }
      seen.set(head, id);
    }
    expect(pair).not.toBeNull();
    const [a, b] = pair!;
    const refA = shortRefAmong(a, [a, b]);
    const refB = shortRefAmong(b, [a, b]);
    expect(refA).not.toBe(refB);
    expect(resolveRefAmong(refA, [a, b])).toBe(a);
    expect(resolveRefAmong(refB, [a, b])).toBe(b);
  });
});
