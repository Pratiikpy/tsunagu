import "server-only";
import { jsonError, log } from "./server";
import { KeepsakeError } from "./keepsakes";

/** Answer a keepsake request: refusals carry their own safe message; anything else is logged. */
export async function keepsakeAnswer(route: string, work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof KeepsakeError) return jsonError(e.status, e.message);
    log.error("keepsake_route_failed", { route, error: String((e as Error)?.stack ?? e).slice(0, 1500) });
    return jsonError(500, "That didn't work, and nothing was taken. Try again.");
  }
}

export async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > 200_000) throw new KeepsakeError(413, "That's far too large.");
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    throw new KeepsakeError(400, "That isn't JSON.");
  }
}
