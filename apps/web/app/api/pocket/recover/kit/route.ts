import { and, desc, eq, inArray } from "drizzle-orm";
import { pocketKits, pockets } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * The kit a recovering device opens: the pocket already being recovered if there is one (so a
 * reload resumes it, even after a new pocket was set up), else the account's working pocket.
 * Ciphertext only; it opens with the person's passkey.
 */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  const rows = await db.select({ id: pockets.id, status: pockets.status }).from(pockets)
    .where(and(eq(pockets.userId, user.id), eq(pockets.role, "main"), inArray(pockets.status, ["active", "closing"])))
    .orderBy(desc(pockets.status));
  const target = rows.find((r) => r.status === "closing") ?? rows.find((r) => r.status === "active");
  if (!target) return jsonError(404, "There is no pocket to recover on this account");
  const [kit] = await db.select().from(pocketKits).where(eq(pocketKits.pocketId, target.id));
  return kit ? Response.json({ version: kit.version, iv: kit.iv, ciphertext: kit.ciphertext }) : jsonError(404, "This pocket has no backup yet");
}
