import { beginRegistration, handleAvailable } from "@tsunagu/auth";
import { db, jsonError, rp } from "@/lib/server";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { handle?: unknown; displayName?: unknown } | null;
  const handle = typeof body?.handle === "string" ? body.handle.trim().toLowerCase() : "";
  const displayName = typeof body?.displayName === "string" ? body.displayName.trim().slice(0, 60) : "";
  const free = await handleAvailable(db, handle);
  if (!free.available) return jsonError(409, free.reason ?? "This name is not available");
  return Response.json(await beginRegistration(db, rp, displayName || handle));
}
