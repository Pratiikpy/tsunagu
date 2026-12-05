import { inArray } from "drizzle-orm";
import { users } from "@tsunagu/db";
import { db, requireUser } from "@/lib/server";

/** Which of these Tsunagu names exist, so a form can say so before saving. Signed-in users only. */
export async function GET(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const names = (new URL(request.url).searchParams.get("names") ?? "").split(",").map((n) => n.trim().replace(/^tsunagu\//, "").toLowerCase())
    .filter((n) => /^[a-z0-9_]{3,30}$/.test(n)).slice(0, 10);
  const found = names.length ? await db.select({ handle: users.handle }).from(users).where(inArray(users.handle, names)) : [];
  const have = new Set(found.map((f) => f.handle));
  return Response.json({ missing: names.filter((n) => !have.has(n)) });
}
