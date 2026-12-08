/**
 * Days, weeks and months as a person lives them: in their own saved time zone, never in UTC. A treat
 * paid at 05:00 on 1 December in Tokyo is December's money there, although it is still 30 November
 * in UTC (QA area F, finding 4). Money, Stats, Supporters, the CSV and the daily push all cut their
 * buckets here, so they agree with each other and with the dates the screens show.
 */

interface Parts { readonly year: number; readonly month: number; readonly day: number; readonly hour: number; readonly minute: number; readonly second: number }

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    formatters.set(timeZone, f);
  }
  return f;
}

/** The wall-clock date and time at `at` in `timeZone`. */
export function zonedParts(at: Date, timeZone: string): Parts {
  const p = Object.fromEntries(formatter(timeZone).formatToParts(at).filter((x) => x.type !== "literal").map((x) => [x.type, Number(x.value)]));
  return { year: p.year ?? 1970, month: p.month ?? 1, day: p.day ?? 1, hour: (p.hour ?? 0) % 24, minute: p.minute ?? 0, second: p.second ?? 0 };
}

/** The first instant of the month `at` falls in, in `timeZone`. */
export function monthStartIn(at: Date, timeZone: string): Date {
  const p = zonedParts(at, timeZone);
  return zonedInstant(timeZone, p.year, p.month, 1);
}

/** How far `timeZone` is ahead of UTC at `at`, in milliseconds. */
function offsetAt(at: number, timeZone: string): number {
  const p = zonedParts(new Date(at), timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}

/**
 * The instant a wall-clock time happens in `timeZone` (months and days may overflow, as in
 * Date.UTC). A time skipped by a clock change resolves to the instant just after the gap.
 */
export function zonedInstant(timeZone: string, year: number, month: number, day: number, hour = 0): Date {
  const wall = Date.UTC(year, month - 1, day, hour);
  let guess = wall - offsetAt(wall, timeZone);
  // Twice is enough for any zone: the second pass settles a guess that crossed a clock change.
  for (let i = 0; i < 2; i++) guess = wall - offsetAt(guess, timeZone);
  return new Date(guess);
}

/** "2026-12": the month `at` falls in, in `timeZone`. */
export function monthKeyIn(at: Date, timeZone: string): string {
  const p = zonedParts(at, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

/** "2026-12-01": the day `at` falls on, in `timeZone`. */
export function dayKeyIn(at: Date, timeZone: string): string {
  const p = zonedParts(at, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** "2026-12-07" moved by `days` calendar days ("2026-12-06" for -1). */
export function addDaysKey(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The first instant of the day `at` falls on in `timeZone`. */
export function dayStartIn(at: Date, timeZone: string): Date {
  const p = zonedParts(at, timeZone);
  return zonedInstant(timeZone, p.year, p.month, p.day);
}

/** Monday 00:00 of the week `at` falls in, in `timeZone`. */
export function weekStartIn(at: Date, timeZone: string): Date {
  const p = zonedParts(at, timeZone);
  const weekday = (new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() + 6) % 7;
  return zonedInstant(timeZone, p.year, p.month, p.day - weekday);
}

/** The Monday `weeks` weeks after (or before, when negative) the Monday `start`, in `timeZone`. */
export function addWeeksIn(start: Date, weeks: number, timeZone: string): Date {
  const p = zonedParts(start, timeZone);
  return zonedInstant(timeZone, p.year, p.month, p.day + 7 * weeks);
}
