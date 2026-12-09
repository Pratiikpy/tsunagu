import "server-only";
import { eq } from "drizzle-orm";
import { isSuiteHandle, SUITE_HEADER, type TestAccountReason } from "@tsunagu/core";
import { users } from "@tsunagu/db";
import { db } from "./server";

/**
 * Mark a new account as a test account when the e2e or QA suites made it: they send SUITE_HEADER on
 * every request, and older scripts name accounts after the moment they made them. Being marked only
 * leaves an account out of the operator's numbers; it changes nothing the person can see or do, so a
 * stranger sending the header gains nothing.
 */
export async function markIfSuiteAccount(userId: string, handle: string | null, request: Request): Promise<TestAccountReason | null> {
  const reason: TestAccountReason | null = request.headers.get(SUITE_HEADER) === "1" ? "suite" : isSuiteHandle(handle, new Date()) ? "handle" : null;
  if (reason) await db.update(users).set({ testAccount: reason }).where(eq(users.id, userId));
  return reason;
}
