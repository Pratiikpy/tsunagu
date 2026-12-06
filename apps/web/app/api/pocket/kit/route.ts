import { and, eq, lt } from "drizzle-orm";
import { pocketKits, pockets } from "@tsunagu/db";
import { pocketRole } from "@/lib/payments";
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

/** Save a newer kit. An older version is refused, so a stale kit can never replace a fresh one. */
export async function PUT(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const pocket = await myPocket(user.id, pocketRole(request));
  if (!pocket) return jsonError(404, "No pocket yet");
  const body = (await request.json().catch(() => null)) as { version?: unknown; iv?: unknown; ciphertext?: unknown } | null;
  if (!body || !Number.isSafeInteger(body.version) || typeof body.iv !== "string" || typeof body.ciphertext !== "string" || body.ciphertext.length > 4_000_000) {
    return jsonError(400, "Malformed backup");
  }
  const version = body.version as number;
  const inserted = await db.insert(pocketKits).values({ pocketId: pocket.id, version, iv: body.iv, ciphertext: body.ciphertext })
    .onConflictDoNothing().returning({ v: pocketKits.version });
  if (inserted.length === 0) {
    const updated = await db.update(pocketKits).set({ version, iv: body.iv, ciphertext: body.ciphertext })
      .where(and(eq(pocketKits.pocketId, pocket.id), lt(pocketKits.version, version))).returning({ v: pocketKits.version });
    if (updated.length === 0) return jsonError(409, "A newer backup is already saved");
  }
  return Response.json({ ok: true, version });
}
