import { and, eq, isNull } from "drizzle-orm";
import { handleAvailable } from "@tsunagu/auth";
import { users } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";
import { markIfSuiteAccount } from "@/lib/test-accounts";

/**
 * Become a creator (ADR-170): a fan account claims its handle, which is its page's link. Only an
 * account without one may claim; a handle, once claimed, is changed nowhere else.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (user.handle) return jsonError(409, "You already have a page");
  const body = (await request.json().catch(() => null)) as { handle?: unknown } | null;
  const handle = typeof body?.handle === "string" ? body.handle.trim().toLowerCase() : "";
  const free = await handleAvailable(db, handle);
  if (!free.available) return jsonError(409, free.reason ?? "This name is not available");
  try {
    const [done] = await db.update(users).set({ handle }).where(and(eq(users.id, user.id), isNull(users.handle))).returning({ id: users.id });
    if (!done) return jsonError(409, "You already have a page");
  } catch (e) {
    // The unique index decides a race between two people claiming the same name.
    if (String((e as { code?: string; cause?: { code?: string } }).code ?? (e as { cause?: { code?: string } }).cause?.code) === "23505") return jsonError(409, "Someone just claimed this name. Try another.");
    throw e;
  }
  await markIfSuiteAccount(user.id, handle, request);
  return Response.json({ ok: true, handle });
}
