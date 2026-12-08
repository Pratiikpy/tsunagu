import { and, eq, isNull } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { db, gateway, requireUser } from "@/lib/server";

/**
 * A pocket says it is going away: its page was hidden, closed or left (lib/pocket-presence.ts).
 * From this moment it no longer counts as connected, so the next sale goes to the helper when one
 * is on, or is held at the hub until the phone is back, instead of being sent to a phone that
 * cannot sign it (QA area A, finding 4: a sale within 25 s of closing went to the closed phone).
 *
 * Its hub runtime is also put to sleep at once. A sale made a moment before she left is paid a
 * moment after: while her runtime stays awake the hub hands that payment straight to it, where it
 * sits in flight with nobody to sign it, past the hub's own deadline, until she opens again (QA
 * area C, finding 1). Asleep, the hub holds it and gives it back on time. The hub refuses while the
 * runtime is still finishing something; that is left as it is. The pocket's next call to the hub
 * wakes the runtime and marks it present again (touchPocket).
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const role = new URL(request.url).searchParams.get("role") === "helper" ? "helper" : "main";
  const gone = await db.update(pockets).set({ lastSeenAt: null })
    .where(and(eq(pockets.userId, user.id), eq(pockets.role, role), eq(pockets.status, "active")))
    .returning({ id: pockets.id, tenantId: pockets.tenantId });
  for (const p of gone) {
    try {
      await gateway.evictTenant(p.tenantId);
      // Only if it is still away: a pocket that came straight back keeps its runtime.
      await db.update(pockets).set({ tenantEvictedAt: new Date() }).where(and(eq(pockets.id, p.id), isNull(pockets.lastSeenAt)));
    } catch {
      // Busy finishing a payment, or the hub is unreachable: the idle sweep tries again later.
    }
  }
  return new Response(null, { status: 204 });
}
