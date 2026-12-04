import { cookies } from "next/headers";
import { endSession } from "@tsunagu/auth";
import { db, SESSION_COOKIE } from "@/lib/server";

export async function POST() {
  const jar = await cookies();
  await endSession(db, jar.get(SESSION_COOKIE)?.value);
  jar.delete(SESSION_COOKIE);
  return Response.json({ ok: true });
}
