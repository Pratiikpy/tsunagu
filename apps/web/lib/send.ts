/**
 * One way for the browser to ask Tsunagu's API to change something, so a failure always reaches the
 * person as a sentence. Before this, each form read `(await r?.json())`, which is `undefined` when
 * the connection drops; reading `.error` from it threw, and the form went quiet with nothing saved
 * (QA area B). Callers keep their own state, so what was typed stays on screen whatever happens.
 *
 * What may be shown (ADR-40): the API's own refusal (`error`, a sentence the server wrote for
 * people), a plain sentence for no connection, or the caller's fallback. Nothing raw.
 */

/** Shown when the request never reached Tsunagu, or no answer came back. */
export const UNREACHABLE = "Tsunagu couldn't be reached, so nothing changed. Check your connection and try again; what you typed is still here.";

export type Sent<T> =
  | { readonly ok: true; readonly status: number; readonly data: T }
  | { readonly ok: false; readonly status: number | null; readonly error: string; readonly code: string | null };

type Options = {
  readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Sent as JSON when present. */
  readonly json?: unknown;
  /** The sentence for a refusal the API gave no words for (a 500, a proxy page). */
  readonly fallback?: string;
};

type Body = { error?: unknown; code?: unknown };

async function readJson(r: Response): Promise<unknown> {
  try { return await r.json(); } catch { return null; }
}

/** Send a request and say, in words a person can read, how it went. Never throws. */
export async function send<T = Record<string, unknown>>(url: string, { method = "POST", json, fallback = "That didn't work. Try again." }: Options = {}): Promise<Sent<T>> {
  let r: Response;
  try {
    r = await fetch(url, json === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(json) });
  } catch (e) {
    // eslint-disable-next-line no-console -- keep the detail for support; the person sees a sentence we wrote
    console.warn("request not sent:", method, url, e instanceof Error ? e.message : e);
    return { ok: false, status: null, error: UNREACHABLE, code: null };
  }
  const body = await readJson(r);
  if (r.ok) return { ok: true, status: r.status, data: (body ?? {}) as T };
  const b = (body && typeof body === "object" ? body : {}) as Body;
  const error = typeof b.error === "string" && b.error.trim() ? b.error : fallback;
  return { ok: false, status: r.status, error, code: typeof b.code === "string" ? b.code : null };
}
