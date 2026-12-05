import { and, eq, inArray } from "drizzle-orm";
import { pockets, users } from "@tsunagu/db";
import { db, requireUser } from "@/lib/server";

/** Which of these Tsunagu names exist, and which have a pocket, so a form can say so before saving. */
export async function GET(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const names = (new URL(request.url).searchParams.get("names") ?? "").split(",").map((n) => n.trim().replace(/^tsunagu\//, "").toLowerCase())
    .filter((n) => /^[a-z0-9_]{3,30}$/.test(n)).slice(0, 10);
  const found = names.length ? await db.select({ id: users.id, handle: users.handle }).from(users).where(inArray(users.handle, names)) : [];
  const have = new Set(found.map((f) => f.handle));
  const pocketed = found.length ? new Set((await db.select({ userId: pockets.userId }).from(pockets)
    .where(and(inArray(pockets.userId, found.map((f) => f.id)), eq(pockets.status, "active"), eq(pockets.role, "main")))).map((p) => p.userId)) : new Set<string>();
  return Response.json({ missing: names.filter((n) => !have.has(n)), noPocket: found.filter((f) => !pocketed.has(f.id)).map((f) => f.handle) });
}
