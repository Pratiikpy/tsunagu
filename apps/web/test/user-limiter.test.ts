import { describe, expect, it } from "vitest";
import { createUserLimiter } from "../lib/user-limiter";

describe("per-person limits (audit 06, L5)", () => {
  it("allows up to the window's units, counts a batch as its size, and refuses past it without taking any", () => {
    const l = createUserLimiter(10, 60_000);
    expect(l.take("a", 8, 0)).toBe(true);
    expect(l.take("a", 3, 1)).toBe(false);
    expect(l.take("a", 2, 2)).toBe(true);
    expect(l.take("a", 1, 3)).toBe(false);
  });
  it("keeps each person's count apart and starts afresh in the next window", () => {
    const l = createUserLimiter(2, 60_000);
    expect(l.take("a", 2, 0)).toBe(true);
    expect(l.take("b", 2, 0)).toBe(true);
    expect(l.take("a", 1, 59_999)).toBe(false);
    expect(l.take("a", 1, 60_000)).toBe(true);
  });
});
