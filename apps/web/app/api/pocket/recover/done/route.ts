import { and, eq, sql } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { db, decryptToken, gateway, jsonError, requireUser } from "@/lib/server";
import { recoveryFinished } from "@tsunagu/core";
import { settledTo } from "@/lib/recovery-server";

/** Settlement arrives less its own small fee; within this counts as all of it (matches the pocket). */
const FEE_ALLOWANCE = 1_000_000n;

/**
 * The recovering device saw one channel's money arrive. That channel counts as done when the hub
 * shows it closed on chain and the chain shows the channel's own settlement paying its balance to
 * the destination, in the channel's units (a token arrives whole; CKB less its fee). Only
 * transactions descending from the channel's commitment transaction count, so an unrelated deposit
 * to the same address can't mark it done (lib/recovery-server.ts settledTo). The pocket's
 * "waiting for on-chain settlement" flag matters only when money was held in a payment
 * (@tsunagu/core recoveryFinished): on testnet it stayed set after a full payout (7 Dec). The old
 * pocket is marked closed once every channel is done.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { channelId?: unknown } | null;
  if (typeof body?.channelId !== "string" || !/^0x[0-9a-f]{64}$/.test(body.channelId)) return jsonError(400, "Missing channel");
  const channelId = body.channelId;
  const [pocket] = await db.select().from(pockets).where(and(eq(pockets.userId, user.id), eq(pockets.role, "main"), eq(pockets.status, "closing"),
    sql`(${pockets.recovery}->>'channelId' = ${channelId} or ${pockets.recovery}->'channels' @> ${JSON.stringify([{ channelId }])}::jsonb)`));
  const recovery = pocket?.recovery;
  if (!pocket?.tokenCiphertext || !recovery?.destination) return jsonError(404, "No recovery in progress");
  const view = (await gateway.tenant("list_channels", [{ include_closed: true }], decryptToken(pocket.tokenCiphertext)).catch(() => null)) as
    { channels: Array<{ channel_id: string; shutdown_transaction_hash?: string | null; state: { state_name: string; state_flags?: string } }> } | null;
  const channel = view?.channels.find((c) => c.channel_id === channelId);
  if (channel?.state.state_name !== "Closed" || !channel.shutdown_transaction_hash) return Response.json({ closed: false });
  const sideSettled = !(channel.state.state_flags ?? "").includes("WAITING_ONCHAIN_SETTLEMENT");
  const now = Date.now();
  const commitment = channel.shutdown_transaction_hash;

  if (!recovery.channels) {
    // A CKB-only pocket (recorded before token channels, or without one): the whole capacity.
    const arrived = await settledTo(commitment, recovery.destination, null);
    const finished = recoveryFinished({ arrived, balance: BigInt(recovery.balance), held: BigInt(recovery.held ?? "0"),
      ...(recovery.heldUntil ? { heldUntil: recovery.heldUntil } : {}), feeAllowance: FEE_ALLOWANCE, sideSettled }, now);
    if (!finished) return Response.json({ closed: false });
    await db.update(pockets).set({ status: "closed" }).where(eq(pockets.id, pocket.id));
    return Response.json({ closed: true });
  }

  const entry = recovery.channels.find((c) => c.channelId === channelId);
  if (!entry) return jsonError(404, "No recovery in progress");
  if (!entry.done) {
    const arrived = await settledTo(commitment, entry.destination, (entry.udtTypeScript ?? null) as Parameters<typeof settledTo>[2]);
    const finished = recoveryFinished({ arrived, balance: BigInt(entry.balance), held: BigInt(entry.held ?? "0"),
      ...(entry.heldUntil ? { heldUntil: entry.heldUntil } : {}), feeAllowance: entry.udtTypeScript ? 0n : FEE_ALLOWANCE, sideSettled }, now);
    if (!finished) return Response.json({ closed: false });
    const channels = recovery.channels.map((c) => (c.channelId === channelId ? { ...c, done: true } : c));
    const allDone = channels.every((c) => c.done);
    await db.update(pockets).set({ recovery: { ...recovery, channels }, ...(allDone ? { status: "closed" as const } : {}) }).where(eq(pockets.id, pocket.id));
  }
  return Response.json({ closed: true });
}
