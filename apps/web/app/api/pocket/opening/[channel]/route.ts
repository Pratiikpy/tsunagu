import { and, eq, ne } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { db, gateway, jsonError, requireUser } from "@/lib/server";

/**
 * Has the hub given up on opening this channel? Fiber records a failed opening (for example a
 * funding transaction it rejected) on the hub's side, which the tenant's own view does not show.
 * Read-only, and only for an opening with one of the caller's own pockets (audit 06, L3): the hub's
 * record names the peer's key, which is matched against the caller's tenants.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ channel: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { channel } = await params;
  if (!/^0x[0-9a-f]{64}$/.test(channel)) return jsonError(400, "Malformed channel id");
  const res = (await gateway.pendingChannels().catch(() => null)) as { channels?: Array<{ channel_id: string; pubkey?: string; state?: { state_name?: string }; failure_detail?: string | null }> } | null;
  const c = res?.channels?.find((x) => x.channel_id === channel);
  if (c && !(await ownsPeer(user.id, c.pubkey))) return jsonError(404, "No such channel");
  const failed = Boolean(c && (c.failure_detail || /Closed|Abort|Abandon|Fail/i.test(c.state?.state_name ?? "")));
  return Response.json({ failed, detail: failed ? (c?.failure_detail ?? c?.state?.state_name ?? null) : null });
}

/** Is `pubkey` the hub-side key of one of this person's pockets? */
async function ownsPeer(userId: string, pubkey: string | undefined): Promise<boolean> {
  if (!pubkey) return false;
  const mine = await db.select({ tenantId: pockets.tenantId }).from(pockets).where(and(eq(pockets.userId, userId), ne(pockets.status, "closed")));
  for (const p of mine) {
    const key = (await gateway.tenantStatus(p.tenantId).catch(() => null))?.invoice_pubkey;
    if (key && key.toLowerCase() === pubkey.toLowerCase()) return true;
  }
  return false;
}
