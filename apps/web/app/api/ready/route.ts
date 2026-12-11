import { readFile } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { createCoalescer } from "@/lib/coalesce";
import { checkReadiness, publicChecks, readinessDetailAllowed, type Readiness } from "@/lib/readiness";
import { db } from "@/lib/server";

/**
 * Readiness: can this app serve a payment right now? Checks the database, the hub and the CKB node
 * (each with a 2 s timeout) and the worker's heartbeat. 200 when ready or degraded (only the
 * worker is behind), 503 when a required dependency is down; `?strict=1` makes degraded a 503 too,
 * for an uptime monitor that should page when the worker stops. No secrets are in the answer.
 *
 * Results are shared for READY_CACHE_MS, so polling it (compose healthcheck, an uptime monitor,
 * a stranger) costs the hub at most one node_info call per window. deploy/RUNBOOK.md, "Health".
 */
export const dynamic = "force-dynamic";

const READY_CACHE_MS = 5_000;
const checks = createCoalescer<Readiness>({ cooldownMs: READY_CACHE_MS, waitMs: Infinity, maxKeys: 4 });

function heartbeatReader(): (() => Promise<string | null>) | undefined {
  const path = process.env.WORKER_HEARTBEAT_FILE?.trim();
  if (!path) return undefined;
  return () => readFile(path, "utf8").catch(() => null);
}

export async function GET(request: Request) {
  const strict = new URL(request.url).searchParams.get("strict") === "1";
  const result = await checks.run("all", () => checkReadiness({
    db: () => db.execute(sql`select 1`),
    fetchImpl: fetch,
    hubRpcUrl: process.env.HUB_RPC_URL,
    operatorToken: process.env.LSP_OPERATOR_TOKEN,
    expectedNodeId: process.env.LSP_NODE_ID,
    ckbRpcUrl: process.env.CKB_RPC_URL,
    readHeartbeat: heartbeatReader(),
    now: Date.now,
  }));
  if (!result.settled || !("value" in result)) {
    return Response.json({ status: "not_ready", checks: {} }, { status: 503, headers: { "cache-control": "no-store" } });
  }
  const r = result.value;
  // Degraded counts as not ready only for a strict caller; the cached checks are the same.
  const status = r.status === "degraded" && strict ? "not_ready" : r.status;
  // Strangers learn which part is down, not why or how slow (audit 06 follow-up, N10); the operator
  // on the server itself (no proxy in between) sees the reasons, as the runbook expects.
  const shown = readinessDetailAllowed(request.headers.get("x-forwarded-for"), process.env.TRUST_PROXY_HEADERS) ? r.checks : publicChecks(r.checks);
  return Response.json({ status, checks: shown }, { status: status === "not_ready" ? 503 : 200, headers: { "cache-control": "no-store" } });
}
