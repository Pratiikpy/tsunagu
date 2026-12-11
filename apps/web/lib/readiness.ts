/**
 * What /api/ready reports (deploy/RUNBOOK.md, "Health"). Each dependency is checked with its own
 * short timeout, in parallel, and reported as ok or not with a reason a person can act on. Nothing
 * secret is ever in the answer: no URLs, tokens, keys or node ids.
 *
 * Required (a failure makes the app not ready, HTTP 503): the database, the hub, the CKB node.
 * Reported (a failure makes the answer "degraded", HTTP 200 unless strict): the worker heartbeat.
 */
import { judgeHeartbeat } from "@tsunagu/notify/ops";

export const CHECK_TIMEOUT_MS = 2_000;
/** The CKB tip should move at least this often (the worker's hub.health uses the same bound). */
export const MAX_TIP_AGE_MS = 10 * 60_000;

export interface Check {
  readonly ok: boolean;
  readonly ms: number;
  readonly reason?: string;
  /** False for a check that does not decide readiness on its own. */
  readonly required: boolean;
}

export interface Readiness {
  readonly status: "ready" | "degraded" | "not_ready";
  readonly checks: Readonly<Record<string, Check>>;
}

export interface ReadinessDeps {
  readonly db: () => Promise<unknown>;
  readonly fetchImpl: typeof fetch;
  readonly hubRpcUrl: string | undefined;
  readonly operatorToken: string | undefined;
  /** The hub the app was set up for; a different node answering is reported. */
  readonly expectedNodeId: string | undefined;
  readonly ckbRpcUrl: string | undefined;
  /** The worker heartbeat file's contents, null when missing; undefined when not configured. */
  readonly readHeartbeat: (() => Promise<string | null>) | undefined;
  readonly now: () => number;
  readonly timeoutMs?: number;
}

class CheckFailed extends Error {}

async function timed(required: boolean, timeoutMs: number, now: () => number, probe: (signal: AbortSignal) => Promise<void>): Promise<Check> {
  const started = now();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new CheckFailed(`no answer within ${timeoutMs} ms`)); }, timeoutMs);
  });
  try {
    await Promise.race([probe(controller.signal), timeout]);
    return { ok: true, ms: now() - started, required };
  } catch (e) {
    // Only reasons written here are shown; a driver's own message could carry a host or a user name.
    const reason = e instanceof CheckFailed ? e.message : "unreachable";
    return { ok: false, ms: now() - started, reason, required };
  } finally {
    clearTimeout(timer);
  }
}

async function rpc(fetchImpl: typeof fetch, url: string, method: string, signal: AbortSignal, token?: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [] }),
      signal,
      cache: "no-store",
    });
  } catch {
    throw new CheckFailed("unreachable");
  }
  if (!res.ok) throw new CheckFailed(`HTTP ${res.status}`);
  let body: { result?: unknown; error?: { message?: unknown } };
  try { body = (await res.json()) as typeof body; } catch { throw new CheckFailed("answer is not JSON"); }
  if (body.error) throw new CheckFailed(/unauthori[sz]ed/i.test(String(body.error.message)) ? "refused the operator token" : "answered with an error");
  if (body.result === undefined) throw new CheckFailed("answer has no result");
  return body.result;
}

export async function checkReadiness(deps: ReadinessDeps, strict = false): Promise<Readiness> {
  const timeoutMs = deps.timeoutMs ?? CHECK_TIMEOUT_MS;
  const t = (required: boolean, probe: (signal: AbortSignal) => Promise<void>) => timed(required, timeoutMs, deps.now, probe);

  const [database, hub, chain, worker] = await Promise.all([
    t(true, async () => { await deps.db(); }),
    t(true, async (signal) => {
      if (!deps.hubRpcUrl || !deps.operatorToken) throw new CheckFailed("not configured");
      const info = (await rpc(deps.fetchImpl, deps.hubRpcUrl, "node_info", signal, deps.operatorToken)) as { pubkey?: unknown };
      if (deps.expectedNodeId && typeof info.pubkey === "string" && info.pubkey.replace(/^0x/, "") !== deps.expectedNodeId.replace(/^0x/, "")) {
        throw new CheckFailed("a different node answers than LSP_NODE_ID names");
      }
    }),
    t(true, async (signal) => {
      if (!deps.ckbRpcUrl) throw new CheckFailed("not configured");
      const header = (await rpc(deps.fetchImpl, deps.ckbRpcUrl, "get_tip_header", signal)) as { timestamp?: unknown };
      let ts: number;
      try { ts = Number(BigInt(String(header.timestamp))); } catch { throw new CheckFailed("tip has no timestamp"); }
      const age = deps.now() - ts;
      if (age > MAX_TIP_AGE_MS) throw new CheckFailed(`tip is ${Math.round(age / 60_000)} minutes old`);
    }),
    deps.readHeartbeat
      ? t(false, async () => {
        const verdict = judgeHeartbeat(await (deps.readHeartbeat as () => Promise<string | null>)(), deps.now());
        if (!verdict.ok) throw new CheckFailed(verdict.reason);
      })
      : Promise.resolve<Check | null>(null),
  ]);

  const checks: Record<string, Check> = { database, hub, chain };
  if (worker) checks.worker = worker;
  const values = Object.values(checks);
  const requiredOk = values.every((c) => c.ok || !c.required);
  const allOk = values.every((c) => c.ok);
  const status = !requiredOk ? "not_ready" : allOk ? "ready" : strict ? "not_ready" : "degraded";
  return { status, checks };
}

/**
 * Whether a readiness caller may see each check's reason and timing (audit 06 follow-up, N10). Behind
 * the proxy (TRUST_PROXY_HEADERS set) only a request that didn't come through it, so has no
 * X-Forwarded-For (the operator's curl on the server, the compose health check), sees them; a local
 * server with no proxy shows them to everyone.
 */
export function readinessDetailAllowed(forwardedFor: string | null, trust: string | undefined): boolean {
  if (trust !== "1" && trust !== "true") return true;
  return !forwardedFor?.trim();
}

/** The checks as a stranger sees them: which passed, nothing about why or how fast. */
export function publicChecks(checks: Readonly<Record<string, Check>>): Record<string, { ok: boolean; required: boolean }> {
  return Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, { ok: c.ok, required: c.required }]));
}
