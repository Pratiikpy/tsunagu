import { describe, expect, test } from "vitest";
import { isFull } from "../src/campaign.js";

const order = { status: "open" as const, joined: 1, target: 2, heldAmount: "300000000", targetAmount: null };
const goal = { status: "open" as const, joined: 3, target: 0, heldAmount: "2500000000", targetAmount: "3000000000" };

describe("an order that takes no more joins", () => {
  test("read as filled by the reconciler", () => {
    expect(isFull({ ...order, status: "filled" })).toBe(true);
    expect(isFull({ ...goal, status: "filled" })).toBe(true);
  });
  test("every place held before the next read: no join, no '0 to go'", () => {
    expect(isFull({ ...order, joined: 2 })).toBe(true);
    expect(isFull(order)).toBe(false);
  });
  test("a goal is full on the amount held, not the people", () => {
    expect(isFull(goal)).toBe(false);
    expect(isFull({ ...goal, heldAmount: "3000000000" })).toBe(true);
  });
  test("closing, settling or finished orders aren't 'full', they're closed", () => {
    for (const status of ["closing", "settling", "complete", "refunded"] as const) expect(isFull({ ...order, joined: 2, status })).toBe(false);
  });
});
