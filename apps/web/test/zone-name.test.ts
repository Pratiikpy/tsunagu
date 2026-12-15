import { describe, expect, it } from "vitest";
import { zoneName } from "../app/home/zone-name";
import { paymentWord, ORDER_WORDS } from "../app/_ui/status-words";

describe("time zones as people read them", () => {
  it("names the zone and keeps its city", () => {
    expect(zoneName("Asia/Manila")).toMatch(/\(Manila\)$/);
    expect(zoneName("Asia/Manila")).not.toContain("Asia/");
  });

  it("uses today's name for the old Indian zone id", () => {
    expect(zoneName("Asia/Calcutta")).toMatch(/\(Kolkata\)$/);
  });

  it("keeps UTC short, and spaces a city's underscores", () => {
    expect(zoneName("UTC")).toBe("UTC");
    expect(zoneName("America/New_York")).toMatch(/\(New York\)$/);
  });

  it("falls back to the city for a zone it can't name", () => {
    expect(zoneName("Not/A_Zone")).toBe("A Zone");
  });
});

describe("the words for where money stands", () => {
  it("says Paid, Held and Returned, never refunded or money back", () => {
    expect(paymentWord("paid")).toBe("Paid");
    expect(paymentWord("held")).toBe("Held");
    expect(paymentWord("refunded")).toBe("Returned");
    expect(ORDER_WORDS.refunded).toBe("Returned");
    expect(ORDER_WORDS.closing).toBe("Returning");
  });

  it("passes an unknown state through rather than hiding it", () => {
    expect(paymentWord("settling")).toBe("settling");
  });
});
