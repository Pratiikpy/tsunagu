import { describe, expect, test } from "vitest";
import { csvCell, toCsv } from "../src/csv.js";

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
  test("keeps line breaks inside a quoted cell and ends rows with CRLF", () => {
    expect(toCsv(["a", "b"], [["line1\nline2", 3]])).toBe('"a","b"\r\n"line1\nline2","3"\r\n');
  });
});
