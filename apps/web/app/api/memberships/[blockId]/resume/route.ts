import { and, eq } from "drizzle-orm";
import { memberships } from "@tsunagu/db";
import { membershipBlock, memberView } from "@/lib/memberships";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * "Keep my membership" after stopping: renewing resumes, and nothing is charged. The month already
 * paid runs on; the next one is approved when renewal opens, like any member's (QA area C, finding
 * 8: "Rejoin" used to charge at once for a month the member had already paid for).
 */
export async function POST(_request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const block = await membershipBlock((await params).blockId);
  if (!block) return jsonError(404, "No such club");
  const now = await memberView(user.id, block.id);
  if (!now.id || now.state !== "cancelled") return jsonError(409, "There's nothing to resume: your membership isn't stopped with time left on it");
  await db.update(memberships).set({ status: "active" }).where(and(eq(memberships.id, now.id), eq(memberships.memberUserId, user.id)));
  return Response.json({ ok: true, periodEnd: now.periodEnd });
}
