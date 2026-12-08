/** QA area D, L-1 and L-2: a refusal names what is wrong with what was typed. */
import { describe, expect, test } from "vitest";
import { amountInputProblem, wholeNumberProblem } from "../src/money.js";

describe("typed amounts", () => {
  test("text, scientific notation and signs are refused as not a number, not as too small", () => {
    for (const t of ["abc", "1e3", "-5", "lots", "1,5", "."]) expect(amountInputProblem(t)).toBe("Write the amount as a number, like 35 or 2.5");
  });
  test("more than eight digits after the point is refused as such", () => {
    expect(amountInputProblem("1.123456789")).toBe("Use at most 8 digits after the point");
  });
  test("numbers and an empty box are left to the form's own limits", () => {
    for (const t of ["", "  ", "35", "2.5", ".5", "1.12345678", "100000"]) expect(amountInputProblem(t)).toBeNull();
  });
});

describe("typed numbers of people", () => {
  test("a fraction is refused, never read as another number (3.5 used to become 35)", () => {
    for (const t of ["3.5", "3,5", "ten", "-3", "1e2"]) expect(wholeNumberProblem(t)).toBe("Write a whole number of people, like 10");
  });
  test("whole numbers and an empty box pass to the limits", () => {
    for (const t of ["", "3", " 10 ", "500"]) expect(wholeNumberProblem(t)).toBeNull();
  });
});
