import { beginLogin } from "@tsunagu/auth";
import { db, rp } from "@/lib/server";

export async function POST() {
  return Response.json(await beginLogin(db, rp));
}
