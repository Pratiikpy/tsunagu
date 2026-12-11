"use client";

import { useSyncExternalStore } from "react";

type Style = "dateTime" | "date" | "weekdayDateTime" | "fullDateTime";

const OPTIONS: Record<Style, Intl.DateTimeFormatOptions> = {
  dateTime: { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" },
  date: { day: "numeric", month: "short" },
  // Deadlines ("Closes Wed 16 Dec, 05:01 GMT+9"): a fan elsewhere sees whose clock it is (fan audit F-28).
  weekdayDateTime: { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" },
  fullDateTime: { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" },
};

/**
 * One way of writing dates everywhere (QA area D, L-3: one flow showed "Fri, Dec 11, 5:02 AM",
 * "Fri 11 Dec, 5:02 am" and "12/8/2026"): Tsunagu writes British English, and the server writes the
 * same words in UTC before the browser moves them into the viewer's own zone. Only the zone changes.
 */
export const HOUSE_LOCALE = "en-GB";

const subscribe = () => () => undefined;

/**
 * A moment in the viewer's own time zone, in Tsunagu's one date style. The server cannot know the zone, so it
 * renders the time in UTC (marked as such) and the browser replaces it with the local form; the
 * two never mismatch during hydration.
 */
export function LocalTime({ iso, style = "dateTime" }: { iso: string; style?: Style }) {
  const onClient = useSyncExternalStore(subscribe, () => true, () => false);
  const date = new Date(iso);
  // A moment in another year says which (QA area B: a 2020 booking time read "1 Jan, 10:00", as if to come).
  const options = date.getUTCFullYear() === new Date().getUTCFullYear() ? OPTIONS[style] : { ...OPTIONS[style], year: "numeric" as const };
  const text = onClient
    ? date.toLocaleString(HOUSE_LOCALE, options)
    : `${date.toLocaleString(HOUSE_LOCALE, { ...options, timeZone: "UTC" })}${style === "date" || style === "weekdayDateTime" ? "" : " UTC"}`;
  // Every moment names its zone on hover or long-press, in the viewer's own words.
  const zone = onClient ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
  return <time dateTime={iso} title={`Your time (${zone})`}>{text}</time>;
}
