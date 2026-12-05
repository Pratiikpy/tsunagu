import { hashPool } from "@tsunagu/db";
import { and, count, eq, isNull } from "drizzle-orm";
import { activePocket, pocketRole } from "@/lib/payments";
import { db, jsonError, requireUser } from "@/lib/server";

const HASH = /^0x[0-9a-f]{64}$/;

/** How many of this pocket's published hashes no request has used yet: the pocket refills from this. */
export async function GET(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const role = pocketRole(request);
  const pocket = await activePocket(user.id, role);
  if (!pocket) return jsonError(404, "No pocket yet");
  const [row] = await db.select({ n: count() }).from(hashPool).where(and(
    eq(hashPool.userId, user.id), isNull(hashPool.usedByRequestId),
    role === "helper" ? eq(hashPool.pocketId, pocket.id) : isNull(hashPool.pocketId)));
  return Response.json({ unused: row?.n ?? 0 });
}

/** The creator's pocket publishes pool hashes; the secrets stay on the device (LLD §6.3). */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const role = pocketRole(request);
  const pocket = await activePocket(user.id, role);
  if (!pocket) return jsonError(404, "No pocket yet");
  const body = (await request.json().catch(() => null)) as { hashes?: unknown } | null;
  const hashes = Array.isArray(body?.hashes) ? body.hashes : [];
  if (hashes.length === 0 || hashes.length > 50 || !hashes.every((h) => typeof h === "string" && HASH.test(h))) return jsonError(400, "Send 1 to 50 payment hashes");
  await db.insert(hashPool).values((hashes as string[]).map((h) => ({ userId: user.id, paymentHash: h, pocketId: role === "helper" ? pocket.id : null }))).onConflictDoNothing();
  return Response.json({ ok: true });
}
