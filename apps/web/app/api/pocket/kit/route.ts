import { and, eq, sql } from "drizzle-orm";
import { STEP_UP_TTL_MS } from "@tsunagu/auth";
import { kitVersionRefusal } from "@tsunagu/core";
import { pocketKits, pockets } from "@tsunagu/db";
import { pocketRole } from "@/lib/payments";
import { hasStepUp, STEP_UP_NEEDED } from "@/lib/step-up";
import { db, jsonError, requireUser } from "@/lib/server";

/** The calling pocket: each pocket, main or helper, keeps its own recovery kit. */
async function myPocket(userId: string, role: "main" | "helper") {
  const [p] = await db.select({ id: pockets.id }).from(pockets).where(and(eq(pockets.userId, userId), eq(pockets.status, "active"), eq(pockets.role, role)));
  return p ?? null;
}

/** The newest recovery kit (ciphertext only, ADR-14). */
export async function GET(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const pocket = await myPocket(user.id, pocketRole(request));
  // ?meta=1: only when the backup was last saved, for the "Backed up" line (no ciphertext sent).
  // No pocket yet is a normal answer here: there is simply no backup.
  if (new URL(request.url).searchParams.get("meta") === "1") {
    if (!pocket) return Response.json({ backup: null }, { headers: { "cache-control": "no-store" } });
    const [m] = await db.select({ version: pocketKits.version, savedAt: pocketKits.updatedAt }).from(pocketKits).where(eq(pocketKits.pocketId, pocket.id));
    return Response.json({ backup: m ? { version: m.version, savedAt: m.savedAt.toISOString() } : null }, { headers: { "cache-control": "no-store" } });
  }
  if (!pocket) return jsonError(404, "No pocket yet");
  const [kit] = await db.select().from(pocketKits).where(eq(pocketKits.pocketId, pocket.id));
  return kit ? Response.json({ version: kit.version, iv: kit.iv, ciphertext: kit.ciphertext }) : jsonError(404, "No backup yet");
}

/**
 * Save a newer kit (audit 06, M2). It needs the pocket screen's passkey check (a step-up grant): a
 * session cookie alone can't overwrite the backup. The version only moves forward, by at most
 * MAX_KIT_VERSION_STEP, so no single save can lock out every later one; an older version is
 * refused, so a stale kit can never replace a fresh one. Decided under the kit row's lock.
 */
export async function PUT(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const pocket = await myPocket(user.id, pocketRole(request));
  if (!pocket) return jsonError(404, "No pocket yet");
  if (!(await hasStepUp(request, user.id, STEP_UP_TTL_MS))) return jsonError(403, STEP_UP_NEEDED);
  const body = (await request.json().catch(() => null)) as { version?: unknown; iv?: unknown; ciphertext?: unknown } | null;
  if (!body || !Number.isSafeInteger(body.version) || typeof body.iv !== "string" || typeof body.ciphertext !== "string" || body.ciphertext.length > 4_000_000) {
    return jsonError(400, "Malformed backup");
  }
  const version = body.version as number;
  const iv = body.iv;
  const ciphertext = body.ciphertext;
  const refusal = await db.transaction(async (tx) => {
    // One writer per pocket's kit at a time: the version is checked and moved under this lock.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`kit:${pocket.id}`}))`);
    const [stored] = await tx.select({ version: pocketKits.version }).from(pocketKits).where(eq(pocketKits.pocketId, pocket.id));
    const why = kitVersionRefusal(stored?.version ?? null, version);
    if (why) return { why, stored: stored?.version ?? 0 };
    if (stored) await tx.update(pocketKits).set({ version, iv, ciphertext }).where(eq(pocketKits.pocketId, pocket.id));
    else await tx.insert(pocketKits).values({ pocketId: pocket.id, version, iv, ciphertext });
    return null;
  });
  if (refusal) {
    if (refusal.why === "Malformed backup") return jsonError(400, refusal.why);
    // The saved version is told, so a pocket whose failed saves ran its counter ahead saves the next
    // one instead of being refused for ever (follow-up N12). It is no secret: the pocket made it.
    return Response.json({ error: refusal.why, storedVersion: refusal.stored }, { status: 409 });
  }
  return Response.json({ ok: true, version });
}
