/**
 * CSV for spreadsheets (RFC 4180, CRLF rows). Every cell is quoted. A cell a spreadsheet would run
 * as a formula (starting with = + - @, a tab or a carriage return) gets a leading apostrophe, so a
 * name like "=HYPERLINK(...)" in an export stays text.
 */
export function csvCell(value: string | number | bigint | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  // Spreadsheets skip leading blanks before a formula sign, and some read the full-width signs
  // (U+FF1D, U+FF0B, U+FF0D, U+FF20) as formulas too (audit 06 follow-up, N9).
  if (/^[\t\r]/.test(s) || /^[\s\u00a0\u3000]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number | bigint | null | undefined>>): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/**
 * Which way a payment went, as the export's Direction column says it. Only money that reached its
 * payee is "Received" or "Sent": money still held, and money that went back, say so, so a filter
 * on Direction = Received adds up to what arrived (QA area F, finding 10).
 */
export function exportDirection(received: boolean, status: "paid" | "held" | "refunded"): string {
  if (status === "paid") return received ? "Received" : "Sent";
  if (status === "held") return received ? "Held for you" : "Held by you";
  return received ? "Went back to them" : "Came back to you";
}

/** "2026-12-01 05:00:00": a moment as the wall clock read in `timeZone`, for a spreadsheet. */
export function exportTimestamp(at: Date, timeZone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(at).filter((p) => p.type !== "literal").map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}:${parts.second}`;
}

/**
 * A worth for the export: two decimals, or three significant digits when it is under a cent, so a
 * small CKB payment doesn't read 0.00 (QA area F, E6).
 */
export function exportWorth(value: number): string {
  if (value === 0 || Math.abs(value) >= 0.01) return value.toFixed(2);
  return value.toFixed(Math.min(12, 2 - Math.floor(Math.log10(Math.abs(value)))));
}
