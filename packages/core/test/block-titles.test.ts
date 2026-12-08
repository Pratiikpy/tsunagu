import { describe, expect, test } from "vitest";
import { defaultBlockTitle, renamedBlockTitle } from "../src/blocks.js";

describe("a block's first title names its creator", () => {
  test("by kind", () => {
    expect(defaultBlockTitle("tip", "Hana")).toBe("Send Hana a treat");
    expect(defaultBlockTitle("ask", "Hana")).toBe("Ask Hana anything");
    expect(defaultBlockTitle("membership", "Hana")).toBe("Hana's club");
  });
  test("never longer than a title may be", () => {
    expect(defaultBlockTitle("tip", "x".repeat(70)).length).toBe(60);
  });
});

describe("when she changes the name on her page", () => {
  test("a title made from her handle follows the new name (the audit's 'Send audmxd7r51f a treat')", () => {
    expect(renamedBlockTitle("Send audmxd7r51f a treat", "tip", ["audmxd7r51f"], "Hana's Sticker Shop")).toBe("Send Hana's Sticker Shop a treat");
    expect(renamedBlockTitle("Ask audmxd7r51f anything", "ask", ["", "audmxd7r51f"], "Hana")).toBe("Ask Hana anything");
    expect(renamedBlockTitle("audmxd7r51f's club", "membership", ["audmxd7r51f"], "Hana")).toBe("Hana's club");
  });
  test("a title made from an earlier name follows too", () => {
    expect(renamedBlockTitle("Send Hana a treat", "tip", ["Hana", "hana_shop"], "Hana's Sticker Shop")).toBe("Send Hana's Sticker Shop a treat");
  });
  test("a title she wrote herself stays hers", () => {
    expect(renamedBlockTitle("Buy me a matcha", "tip", ["audmxd7r51f"], "Hana")).toBeNull();
    expect(renamedBlockTitle("Send Kei a treat", "tip", ["audmxd7r51f"], "Hana")).toBeNull();
  });
  test("other kinds of block have no name in their title", () => {
    expect(renamedBlockTitle("Something special", "unlock", ["audmxd7r51f"], "Hana")).toBeNull();
  });
  test("a commission or booking title made from the handle follows the new name (QA area B)", () => {
    expect(renamedBlockTitle("Commission bcmxebo1vy", "ask", ["", "bcmxebo1vy"], "Hana's Matcha Stall")).toBe("Commission Hana's Matcha Stall");
    expect(renamedBlockTitle("Book a session with bcmxebo1vy", "ask", ["bcmxebo1vy"], "Hana")).toBe("Book a session with Hana");
    expect(renamedBlockTitle("Commission Kei", "ask", ["bcmxebo1vy"], "Hana")).toBeNull();
  });
  test("the same name again changes nothing", () => {
    expect(renamedBlockTitle("Send Hana a treat", "tip", ["Hana"], "Hana")).toBeNull();
  });
});
