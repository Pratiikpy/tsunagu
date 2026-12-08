"use client";

import { useSyncExternalStore } from "react";

type Style = "dateTime" | "date" | "weekdayDateTime" | "fullDateTime";

const OPTIONS: Record<Style, Intl.DateTimeFormatOptions> = {
  dateTime: { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" },
  date: { day: "numeric", month: "short" },
  weekdayDateTime: { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" },
  fullDateTime: { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" },
};

const subscribe = () => () => undefined;

/**
 * A moment in the viewer's own time zone and language. The server cannot know either, so it
 * renders the time in UTC (marked as such) and the browser replaces it with the local form; the
 * two never mismatch during hydration.
 */
export function LocalTime({ iso, style = "dateTime" }: { iso: string; style?: Style }) {
  const onClient = useSyncExternalStore(subscribe, () => true, () => false);
  const date = new Date(iso);
  const text = onClient
    ? date.toLocaleString(undefined, OPTIONS[style])
    : `${date.toLocaleString("en-GB", { ...OPTIONS[style], timeZone: "UTC" })}${style === "date" ? "" : " UTC"}`;
  return <time dateTime={iso}>{text}</time>;
}
