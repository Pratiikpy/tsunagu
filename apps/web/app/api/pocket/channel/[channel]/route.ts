import { and, eq, ne } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { db, decryptToken, gateway, jsonError, requireUser } from "@/lib/server";

/**
 * The hub's own state for one of the signed-in person's channels (closed ones included). The
 * pocket's own view can lag a close the hub made while its runtime slept; this is the hub's record.
 * Only a channel one of this person's pockets holds is answered.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ channel: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { channel } = await params;
  if (!/^0x[0-9a-f]{64}$/.test(channel)) return jsonError(400, "Malformed channel id");
  const mine = await db.select({ token: pockets.tokenCiphertext }).from(pockets).where(and(eq(pockets.userId, user.id), ne(pockets.status, "closed")));
  let owned = false;
  for (const p of mine) {
    if (!p.token) continue;
    const r = (await gateway.tenant("list_channels", [{ include_closed: true }], decryptToken(p.token)).catch(() => null)) as { channels?: Array<{ channel_id: string }> } | null;
    if (r?.channels?.some((c) => c.channel_id === channel)) { owned = true; break; }
  }
  if (!owned) return jsonError(404, "No such channel");
  const state = await gateway.hubChannelState(channel).catch(() => null);
  return Response.json({ state }, { headers: { "cache-control": "no-store" } });
}
