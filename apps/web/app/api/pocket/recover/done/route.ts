import { and, eq, sql } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { closingTransaction, recoveryOutcome } from "@tsunagu/core";
import { db, decryptToken, gateway, jsonError, log, requireUser } from "@/lib/server";
import { settlement } from "@/lib/recovery-server";

/** Settlement arrives less its own small fee; within this counts as all of it (matches the pocket). */
const FEE_ALLOWANCE = 1_000_000n;

/**
 * Where one recovered channel stands, read from the chain by the server itself (ADR-35). The
 * recovering device asks after each round. A channel is finished only when Fiber's settlement of it
 * is complete on chain: no cell descending from its commitment transaction is still unspent, so no
 * step can need the device's signature again. Until then the device keeps answering the
 * watchtower, whatever has arrived (the pocket's reserve and a returning hold come in later steps).
 * `arrived` is what the settlement's own transactions paid the destination, never an unrelated
 * deposit; a finished channel that paid less than the free balance is recorded as `short` and the
 * screen says so. The old pocket is marked closed once every channel is finished.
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
  const entry = recovery.channels?.find((c) => c.channelId === channelId);
  if (recovery.channels && !entry) return jsonError(404, "No recovery in progress");
  if (entry?.done) return Response.json({ closed: true, complete: true, arrived: entry.arrived ?? null, short: entry.short ?? false });

  const view = (await gateway.tenant("list_channels", [{ include_closed: true }], decryptToken(pocket.tokenCiphertext)).catch(() => null)) as
    { channels: Array<{ channel_id: string; channel_outpoint?: string | null; shutdown_transaction_hash?: string | null; state: { state_name: string } }> } | null;
  const channel = view?.channels.find((c) => c.channel_id === channelId);
  // The transaction that closed the channel: the pocket's own view names it once it saw the close,
  // but a recovered pocket's view can stay at ChannelReady after the hub force-closed (seen on the
  // dev hub, 7 Dec), so the chain is asked which transaction spent the channel's funding cell.
  const closing = channel?.state.state_name === "Closed" && channel.shutdown_transaction_hash ? channel.shutdown_transaction_hash
    : channel?.channel_outpoint ? await closingTransaction((method, params) => gateway.ckb(method, params), channel.channel_outpoint) : null;
  if (!closing) return Response.json({ closed: false, complete: false, arrived: "0", short: false });

  const destination = entry?.destination ?? recovery.destination;
  const udt = (entry?.udtTypeScript ?? null) as Parameters<typeof settlement>[2];
  const s = await settlement(closing, destination, udt);
  const balance = BigInt(entry?.balance ?? recovery.balance);
  const outcome = recoveryOutcome(s, balance, udt ? 0n : FEE_ALLOWANCE);
  const arrived = s.arrived.toString();
  if (!outcome.finished) return Response.json({ closed: false, complete: false, arrived, short: false });
  if (outcome.short) log.error("pocket_recovery_short", { pocketId: pocket.id, channelId, balance: balance.toString(), arrived });

  if (!recovery.channels) {
    // A CKB-only pocket (recorded before token channels, or without one).
    await db.update(pockets).set({ status: "closed", recovery: { ...recovery, arrived, short: outcome.short } }).where(eq(pockets.id, pocket.id));
    return Response.json({ closed: true, complete: true, arrived, short: outcome.short });
  }
  const channels = recovery.channels.map((c) => (c.channelId === channelId ? { ...c, done: true, arrived, short: outcome.short } : c));
  const allDone = channels.every((c) => c.done);
  await db.update(pockets).set({ recovery: { ...recovery, channels }, ...(allDone ? { status: "closed" as const } : {}) }).where(eq(pockets.id, pocket.id));
  return Response.json({ closed: true, complete: true, arrived, short: outcome.short });
}
