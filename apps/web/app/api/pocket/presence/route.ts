import { and, eq } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { db, requireUser } from "@/lib/server";

/**
 * A pocket says it is going away: its page was hidden, closed or left (lib/pocket-presence.ts).
 * From this moment it no longer counts as connected, so the next sale goes to the helper when one
 * is on, or is held at the hub until the phone is back, instead of being sent to a phone that
 * cannot sign it (QA area A, finding 4: a sale within 25 s of closing went to the closed phone).
 * The pocket's next call to the hub marks it present again (touchPocket).
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const role = new URL(request.url).searchParams.get("role") === "helper" ? "helper" : "main";
  await db.update(pockets).set({ lastSeenAt: null })
    .where(and(eq(pockets.userId, user.id), eq(pockets.role, role), eq(pockets.status, "active")));
  return new Response(null, { status: 204 });
}
