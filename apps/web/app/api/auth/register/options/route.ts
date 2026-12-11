import { beginRegistration, handleAvailable } from "@tsunagu/auth";
import { FAN_NAME_MAX, validFanName } from "@/lib/fan-account";
import { db, jsonError, rp } from "@/lib/server";

/**
 * Step 1 of making an account. A creator claims a handle (her page's link); a fan who came to pay
 * someone (`fan: true`) gives only the name creators see, and gets no handle and no page (ADR-170).
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { handle?: unknown; displayName?: unknown; fan?: unknown } | null;
  if (body?.fan === true) {
    const name = typeof body.displayName === "string" ? body.displayName.trim() : "";
    if (!validFanName(name)) return jsonError(400, `Your name needs 1 to ${FAN_NAME_MAX} characters`);
    return Response.json(await beginRegistration(db, rp, name));
  }
  const handle = typeof body?.handle === "string" ? body.handle.trim().toLowerCase() : "";
  const displayName = typeof body?.displayName === "string" ? body.displayName.trim().slice(0, 60) : "";
  const free = await handleAvailable(db, handle);
  if (!free.available) return jsonError(409, free.reason ?? "This name is not available");
  return Response.json(await beginRegistration(db, rp, displayName || handle));
}
