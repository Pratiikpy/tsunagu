import { describe, expect, test } from "vitest";
import { csvCell, exportDirection, exportTimestamp, exportWorth, toCsv } from "../src/csv.js";

describe("the payments export (QA area F)", () => {
  test("held and returned money is never 'Received' or 'Sent'", () => {
    expect(exportDirection(true, "paid")).toBe("Received");
    expect(exportDirection(false, "paid")).toBe("Sent");
    expect(exportDirection(true, "held")).toBe("Held for you");
    expect(exportDirection(true, "refunded")).toBe("Went back to them");
    expect(exportDirection(false, "refunded")).toBe("Came back to you");
  });
  test("times are written as the creator's own clock reads them", () => {
    const at = new Date("2026-11-30T20:00:00Z");
    expect(exportTimestamp(at, "Asia/Tokyo")).toBe("2026-12-01 05:00:00");
    expect(exportTimestamp(at, "UTC")).toBe("2026-11-30 20:00:00");
  });
  test("a worth under a cent keeps three significant digits instead of reading 0.00", () => {
    expect(exportWorth(3)).toBe("3.00");
    expect(exportWorth(0.004912)).toBe("0.00491");
    expect(exportWorth(0.0000123)).toBe("0.0000123");
    expect(exportWorth(0)).toBe("0.00");
  });
});

describe("csv", () => {
  test("quotes every cell and doubles quotes inside", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(12n)).toBe('"12"');
  });
  test("neutralises cells a spreadsheet would run as formulas", () => {
    for (const bad of ["=HYPERLINK(\"x\")", "+1+1", "-2", "@SUM(A1)", "\tcmd"]) expect(csvCell(bad).startsWith(`"'`)).toBe(true);
    expect(csvCell("Mia")).toBe('"Mia"');
  });
  test("also after leading blanks, and with full-width signs (follow-up N9)", () => {
    for (const bad of [" =1+1", "  @SUM(A1)", "\u00a0=cmd", "\u3000+1", "\uff1dHYPERLINK(\"x\")", "\n=1"]) {
      expect(csvCell(bad).startsWith(`"'`), JSON.stringify(bad)).toBe(true);
    }
    expect(csvCell("Mia = me")).toBe('"Mia = me"');
    expect(csvCell("\nline")).toBe('"\nline"');
  });
  test("keeps line breaks inside a quoted cell and ends rows with CRLF", () => {
    expect(toCsv(["a", "b"], [["line1\nline2", 3]])).toBe('"a","b"\r\n"line1\nline2","3"\r\n');
  });
});
