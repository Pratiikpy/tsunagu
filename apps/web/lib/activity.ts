import "server-only";
import { recordActivity } from "@tsunagu/notify";
import { db } from "./server";

/** Write one entry to a person's activity list from the web app (ADR-164), once per kind and subject. */
export async function recordActivityFor(userId: string, kind: string, subject: string, message: { title: string; body: string; url: string }): Promise<void> {
  await recordActivity(db, [{ userId, kind, subject, message }]);
}
