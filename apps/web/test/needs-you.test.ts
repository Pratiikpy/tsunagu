import { describe, expect, it } from "vitest";
import { needsYou } from "../lib/needs-you";

const now = Date.UTC(2026, 11, 11);
const day = 86_400_000;
const at = (d: number) => new Date(now + d * day).toISOString();
const order = (id: string, status: string, d: number, kind: "group_order" | "goal" = "group_order") =>
  ({ id, kind, title: `Order ${id}`, status, deadline: at(d), heldAmount: "6000000000", assetId: "ckb" as const, joined: 2 });
const ask = (id: string, d: number, kind = "commission", waiting = false) =>
  ({ id, kind, question: "A sticker of my cat Mochi asleep on a stack of books. Pastel, please.", deadline: at(d), price: "12000000000", assetId: "ckb" as const, waiting });

describe("what needs the creator", () => {
  it("offers Confirm on a full order, not Open (the audit's buried confirm)", () => {
    const rows = needsYou({ asks: [], orders: [order("a", "filled", 3)], ordersToSend: 0, now });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: "Confirm", href: "/home/orders/a", deadline: at(3) });
  });
  it("says a reached goal charges every supporter", () => {
    expect(needsYou({ asks: [], orders: [order("g", "filled", 5, "goal")], ordersToSend: 0, now })[0]?.detail).toMatch(/Goal reached/);
  });
  it("leaves out open, settling and past-deadline orders", () => {
    expect(needsYou({ asks: [], orders: [order("o", "open", 3), order("s", "settling", 3), order("p", "filled", -1)], ordersToSend: 0, now })).toEqual([]);
  });
  it("names the action per kind, soonest deadline first, with orders to send last", () => {
    const rows = needsYou({ asks: [ask("c", 6), ask("b", 2, "booking"), ask("q", 4, "question", true)], orders: [order("a", "filled", 3)], ordersToSend: 2, now });
    expect(rows.map((r) => r.action)).toEqual(["Mark done", "Confirm", "Answer", "Deliver", "Send"]);
    expect(rows[2]?.detail).toMatch(/accept the money/);
    expect(rows.at(-1)?.title).toBe("2 shop orders to send");
    expect(rows[3]?.title.length).toBeLessThan(90);
  });
});
