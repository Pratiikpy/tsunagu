import { and, eq, sql } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { db, decryptToken, gateway, jsonError, requireUser } from "@/lib/server";

/** Settlement arrives less its own small fee; within this counts as all of it (matches the pocket). */
const FEE_ALLOWANCE = 1_000_000n;

/**
 * The recovering device saw money arrive. The old pocket is marked closed only when both sources
 * agree: the hub says the channel's on-chain settlement is complete (no WAITING_ONCHAIN_SETTLEMENT:
 * every held payment has come back or been paid), and the chain shows the pocket's balance at the
 * destination on top of what it held before. Before that the answer is "not yet".
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { channelId?: unknown } | null;
  if (typeof body?.channelId !== "string") return jsonError(400, "Missing channel");
  const [pocket] = await db.select().from(pockets).where(and(eq(pockets.userId, user.id), eq(pockets.role, "main"), eq(pockets.status, "closing"),
    sql`${pockets.recovery}->>'channelId' = ${body.channelId}`));
  const recovery = pocket?.recovery;
  if (!pocket?.tokenCiphertext || !recovery?.destination) return jsonError(404, "No recovery in progress");
  const view = (await gateway.tenant("list_channels", [{ include_closed: true }], decryptToken(pocket.tokenCiphertext)).catch(() => null)) as
    { channels: Array<{ channel_id: string; state: { state_name: string; state_flags?: string } }> } | null;
  const channel = view?.channels.find((c) => c.channel_id === recovery.channelId);
  const settled = channel?.state.state_name === "Closed" && !(channel.state.state_flags ?? "").includes("WAITING_ONCHAIN_SETTLEMENT");
  const capacity = (await gateway.ckb("get_cells_capacity", [{ script: recovery.destination, script_type: "lock" }])) as { capacity: string } | null;
  const arrived = capacity ? BigInt(capacity.capacity) - BigInt(recovery.baseline) : 0n;
  if (!settled || arrived + FEE_ALLOWANCE < BigInt(recovery.balance)) return Response.json({ closed: false });
  await db.update(pockets).set({ status: "closed" }).where(eq(pockets.id, pocket.id));
  return Response.json({ closed: true });
}
