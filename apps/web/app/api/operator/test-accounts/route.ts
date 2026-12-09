import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { users } from "@tsunagu/db";
import { isOperator } from "@/lib/retention";
import { currentUser, db, jsonError } from "@/lib/server";

/**
 * The operator marks an account as a test account, or counts it as real again (PLAN 10.3). Anyone
 * else gets the same 404 as a path that does not exist, so the route does not reveal itself.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!isOperator(user?.id)) notFound();
  const body = (await request.json().catch(() => null)) as { handle?: unknown; test?: unknown } | null;
  const handle = typeof body?.handle === "string" ? body.handle.trim().replace(/^@/, "").toLowerCase() : "";
  if (!/^[a-z0-9_]{3,30}$/.test(handle) || typeof body?.test !== "boolean") return jsonError(400, "Give a handle and whether it is a test account.");
  const [row] = await db.update(users).set({ testAccount: body.test ? "operator" : null }).where(eq(users.handle, handle))
    .returning({ handle: users.handle, testAccount: users.testAccount });
  if (!row) return jsonError(404, `No account has the handle ${handle}.`);
  return Response.json({ ok: true, handle: row.handle, testAccount: row.testAccount });
}

/**
 * Every other method: the ordinary not-found page for everyone but the operator, so the route
 * answers exactly like a path that does not exist (a bare 405 would show that something is here).
 */
async function otherMethod(): Promise<Response> {
  const user = await currentUser();
  if (!isOperator(user?.id)) notFound();
  return jsonError(405, "Use POST.");
}
export const GET = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
