"use client";

import { useEffect } from "react";
import { browserTimeZone } from "@/lib/browser-time-zone";

/**
 * For a person whose time zone was never saved (signed up before it was, and not signed in since):
 * saves this browser's once, so quiet hours hold pushes until morning where they are, not in UTC.
 * Renders nothing.
 */
export function RememberTimeZone() {
  useEffect(() => {
    void fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ timeZone: browserTimeZone() }) }).catch(() => undefined);
  }, []);
  return null;
}
