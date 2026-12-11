/**
 * The sign-up name check. A name is only ever reported taken when the server says so; a rate limit,
 * an outage or a dropped connection is "unknown", retried with back-off, and never shown as "Not
 * available" (creator audit P1-2: a 429 on a shared network read as every name being taken).
 */
export type HandleCheck =
  | { state: "ok" }
  | { state: "no"; reason: string }
  | { state: "unknown"; retryInMs: number };

/** How long to wait before the next try after `attempt` failed tries (1, 2, …), honouring Retry-After. */
export function retryDelayMs(attempt: number, retryAfterHeader: string | null): number {
  const asked = retryAfterHeader !== null && /^\d+$/.test(retryAfterHeader.trim()) ? Number(retryAfterHeader.trim()) * 1000 : null;
  const backoff = Math.min(2000 * 2 ** Math.max(0, attempt - 1), 30_000);
  return Math.min(asked ?? backoff, 60_000);
}

/** Read one response from GET /api/handles into what the screen shows. */
export async function readHandleResponse(r: Pick<Response, "ok" | "status" | "json" | "headers">, attempt: number): Promise<HandleCheck> {
  if (!r.ok) return { state: "unknown", retryInMs: retryDelayMs(attempt, r.headers.get("retry-after")) };
  const j = (await r.json().catch(() => null)) as { available?: unknown; reason?: unknown } | null;
  if (!j || typeof j.available !== "boolean") return { state: "unknown", retryInMs: retryDelayMs(attempt, null) };
  if (j.available) return { state: "ok" };
  return { state: "no", reason: typeof j.reason === "string" && j.reason ? j.reason : "Someone already has this name" };
}

/** Ask the server whether `handle` can be claimed; a network failure is "unknown", not "taken". */
export async function checkHandle(handle: string, attempt: number, signal: AbortSignal): Promise<HandleCheck> {
  try {
    const r = await fetch(`/api/handles?h=${encodeURIComponent(handle)}`, { signal, cache: "no-store" });
    return await readHandleResponse(r, attempt);
  } catch (e) {
    if (signal.aborted) throw e;
    return { state: "unknown", retryInMs: retryDelayMs(attempt, null) };
  }
}
