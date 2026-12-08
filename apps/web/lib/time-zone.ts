import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { savedTimeZone, validTimeZone } from "@tsunagu/core";
import { users } from "@tsunagu/db";

/**
 * The zone a person's days and months are cut in on Money, Stats, Supporters and the CSV: the zone
 * they saved (from their browser at sign-up or sign-in, or in Settings), else UTC. A Tokyo
 * creator's treat paid at 05:00 on 1 December is December's money (QA area F, finding 4).
 */
export async function savedZoneOf(userId: string): Promise<string> {
  const [row] = await db.select({ prefs: users.notifyPrefs }).from(users).where(eq(users.id, userId));
  return savedTimeZone(row?.prefs) ?? "UTC";
}
import { db } from "./server";

/**
 * Save the time zone of the browser a person signed up or signed in from, so quiet hours hold
 * pushes until morning where they are, not in UTC. `set` (sign-up, or the person's own Settings)
 * replaces any zone saved before; `if-missing` (sign-in, or a later visit) only fills in a zone
 * that was never saved. Other notification choices are kept as they are.
 */
export async function rememberTimeZone(userId: string, timeZone: unknown, mode: "set" | "if-missing"): Promise<boolean> {
  if (typeof timeZone !== "string" || !validTimeZone(timeZone)) return false;
  const missing = sql`(${users.notifyPrefs} IS NULL OR ${users.notifyPrefs}->>'timeZone' IS NULL)`;
  const updated = await db.update(users).set({ notifyPrefs: sql`coalesce(${users.notifyPrefs}, '{}'::jsonb) || jsonb_build_object('timeZone', ${timeZone}::text)` })
    .where(and(eq(users.id, userId), mode === "if-missing" ? missing : undefined)).returning({ id: users.id });
  return updated.length > 0;
}
