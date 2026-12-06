import { and, eq, sql } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { db, gateway, jsonError, requireUser } from "@/lib/server";

/** Settlement arrives less its own small fee; within this counts as all of it (matches the pocket). */
const FEE_ALLOWANCE = 1_000_000n;
/** How long after the last hold expires its timeout spend is given to land on chain. */
const HELD_SETTLE_GRACE_MS = 24 * 3_600_000;

/**
 * The recovering device saw the money arrive. The old pocket is marked closed once the chain
 * agrees: the destination holds the recovered balance on top of what it had when recovery began.
 * Before that the answer is simply "not yet", and the page asks again on its next round.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { channelId?: unknown } | null;
  if (typeof body?.channelId !== "string") return jsonError(400, "Missing channel");
  const [pocket] = await db.select().from(pockets).where(and(eq(pockets.userId, user.id), eq(pockets.role, "main"), eq(pockets.status, "closing"),
    sql`${pockets.recovery}->>'channelId' = ${body.channelId}`));
  const recovery = pocket?.recovery;
  if (!pocket || !recovery?.destination) return jsonError(404, "No recovery in progress");
  const capacity = (await gateway.ckb("get_cells_capacity", [{ script: recovery.destination, script_type: "lock" }])) as { capacity: string } | null;
  const arrived = capacity ? BigInt(capacity.capacity) - BigInt(recovery.baseline) : 0n;
  const balance = BigInt(recovery.balance);
  const held = BigInt(recovery.held ?? "0");
  if (arrived + FEE_ALLOWANCE < balance) return Response.json({ closed: false });
  // Held money: done when it has come back too, or once its holds are well past expiry (by then it
  // either came back or the order filled and paid it out, which is where it was meant to go).
  const heldSettled = held === 0n || arrived + 2n * FEE_ALLOWANCE >= balance + held || Date.now() > (recovery.heldUntil ?? 0) + HELD_SETTLE_GRACE_MS;
  if (!heldSettled) return Response.json({ closed: false, heldPending: true });
  await db.update(pockets).set({ status: "closed" }).where(eq(pockets.id, pocket.id));
  return Response.json({ closed: true });
}
