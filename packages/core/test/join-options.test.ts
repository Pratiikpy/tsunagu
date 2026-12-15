import { describe, expect, test } from "vitest";
import { joinSetupFromConfig, NO_JOIN_SETUP, parseJoinInput, parseJoinSetup, trackRecordLine } from "../src/join-options.js";

const setup = (raw: unknown) => {
  const r = parseJoinSetup(raw);
  if ("error" in r) throw new Error(r.error);
  return r.setup;
};

describe("parseJoinSetup", () => {
  test("no setup asks nothing and takes one each", () => {
    expect(setup(undefined)).toEqual(NO_JOIN_SETUP);
    expect(joinSetupFromConfig({ description: "old row" })).toEqual(NO_JOIN_SETUP);
  });
  test("tidies choices, names and prompts", () => {
    expect(setup({ options: [" S ", "M", "  L"], optionLabel: " Size ", contactPrompt: " Where should I send it? ", maxPerJoiner: 3 }))
      .toEqual({ options: ["S", "M", "L"], optionLabel: "Size", contactPrompt: "Where should I send it?", maxPerJoiner: 3 });
  });
  test("refuses one choice, duplicates, too many and silly limits", () => {
    expect(parseJoinSetup({ options: ["Only"] })).toHaveProperty("error");
    expect(parseJoinSetup({ options: ["S", "s"] })).toHaveProperty("error");
    expect(parseJoinSetup({ options: Array.from({ length: 13 }, (_, i) => `o${i}`) })).toHaveProperty("error");
    expect(parseJoinSetup({ maxPerJoiner: 0 })).toHaveProperty("error");
    expect(parseJoinSetup({ maxPerJoiner: 11 })).toHaveProperty("error");
    expect(parseJoinSetup({ maxPerJoiner: 1.5 })).toHaveProperty("error");
    expect(parseJoinSetup("junk")).toHaveProperty("error");
  });
});

describe("parseJoinInput", () => {
  const s = setup({ options: ["S", "M"], optionLabel: "Size", contactPrompt: "Address?", maxPerJoiner: 3 });
  test("accepts a valid join and matches the choice whatever its case", () => {
    expect(parseJoinInput(s, { quantity: 2, option: "m", contact: " 1 Road " }, 5)).toEqual({ input: { quantity: 2, option: "M", contact: "1 Road" } });
  });
  test("defaults to one, and refuses more than allowed or left", () => {
    expect(parseJoinInput(NO_JOIN_SETUP, {}, 4)).toEqual({ input: { quantity: 1, option: null, contact: null } });
    expect(parseJoinInput(s, { quantity: 4, option: "S", contact: "x" }, 10)).toHaveProperty("error");
    expect(parseJoinInput(s, { quantity: 3, option: "S", contact: "x" }, 2)).toEqual({ error: "Only 2 places are left" });
    expect(parseJoinInput(s, { quantity: 0, option: "S", contact: "x" }, 2)).toHaveProperty("error");
    expect(parseJoinInput(NO_JOIN_SETUP, { quantity: 2 }, 5)).toEqual({ error: "This order takes one each" });
  });
  test("asks for the choice and the answer the organizer needs", () => {
    expect(parseJoinInput(s, { quantity: 1, option: "XL", contact: "x" }, 2)).toEqual({ error: "Pick a size" });
    expect(parseJoinInput(s, { quantity: 1, option: "S", contact: "  " }, 2)).toEqual({ error: 'Answer "Address?"' });
    expect(parseJoinInput(s, { quantity: 1, option: "S", contact: "x".repeat(301) }, 2)).toHaveProperty("error");
  });
  test("a goal has no places to run out of", () => {
    expect(parseJoinInput(s, { quantity: 3, option: "S", contact: "x" }, null)).toHaveProperty("input");
  });
});

describe("trackRecordLine", () => {
  test("says nothing for a new organizer, and only counts it has", () => {
    expect(trackRecordLine({ filled: 0, returned: 0, shipped: 0, confirmed: 0, places: 0 })).toBeNull();
    expect(trackRecordLine({ filled: 1, returned: 0, shipped: 0, confirmed: 0, places: 0 })).toBe("1 group order filled.");
    expect(trackRecordLine({ filled: 3, returned: 1, shipped: 9, confirmed: 7, places: 10 })).toBe("3 group orders filled; 1 didn't, and every joiner's money went back. Joiners confirmed 7 of 10 deliveries.");
    expect(trackRecordLine({ filled: 0, returned: 2, shipped: 0, confirmed: 0, places: 0 })).toBe("2 group orders didn't fill, and every joiner's money went back.");
    // Nothing confirmed yet says nothing about delivery, rather than "0 of 3".
    expect(trackRecordLine({ filled: 1, returned: 1, shipped: 3, confirmed: 0, places: 3 })).toBe("1 group order filled; 1 didn't, and every joiner's money went back.");
  });
});
