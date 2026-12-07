const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "2 days 3 h", "17 h 40 min", "40 min": how long is left, to the minute, in words. */
export function durationText(ms: number): string {
  if (ms < MINUTE) return "less than a minute";
  if (ms >= DAY) {
    const days = Math.floor(ms / DAY);
    const hours = Math.floor((ms % DAY) / HOUR);
    return `${days} day${days === 1 ? "" : "s"}${hours ? ` ${hours} h` : ""}`;
  }
  const hours = Math.floor(ms / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  if (!hours) return `${minutes} min`;
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

/** How much of a waiting window is left, 0 to 100, for the bar under each payment. */
export function percentLeft(since: string, until: string, now: number): number {
  const total = Date.parse(until) - Date.parse(since);
  const left = Date.parse(until) - now;
  if (!(total > 0)) return 0;
  return Math.max(0, Math.min(100, (left * 100) / total));
}
