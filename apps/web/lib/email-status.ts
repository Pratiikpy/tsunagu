import "server-only";
import { eq } from "drizzle-orm";
import { emailAddresses } from "@tsunagu/db";
import { emailTransport } from "@tsunagu/notify";
import { db } from "./server";

/** This person's email, or null when email isn't set up here, so the card is not shown at all (ADR-196). */
export async function emailStatus(userId: string): Promise<{ email: string | null; verified: boolean } | null> {
  if (!emailTransport()) return null;
  const [row] = await db.select({ email: emailAddresses.email, verifiedAt: emailAddresses.verifiedAt }).from(emailAddresses).where(eq(emailAddresses.userId, userId));
  return { email: row?.email ?? null, verified: Boolean(row?.verifiedAt) };
}
