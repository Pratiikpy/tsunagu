import { and, eq } from "drizzle-orm";
import { memberships } from "@tsunagu/db";
import { membershipBlock, memberView } from "@/lib/memberships";
import { db, jsonError, requireUser } from "@/lib/server";

/** "Not this month": stop renewing. Perks last to the end of the month already paid. */
export async function POST(_request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const block = await membershipBlock((await params).blockId);
  if (!block) return jsonError(404, "No such club");
  const now = await memberView(user.id, block.id);
  if (!now.id || now.monthsPaid === 0) return jsonError(409, "You're not a member");
  if (now.paying) return jsonError(409, "A payment is on its way; wait for it to land or fail");
  await db.update(memberships).set({ status: "cancelled" }).where(and(eq(memberships.id, now.id), eq(memberships.memberUserId, user.id)));
  return Response.json({ ok: true });
}
