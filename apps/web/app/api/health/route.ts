/**
 * Liveness: the web process is up and serving. It touches nothing else, so a slow database or hub
 * never makes the process look dead (that is /api/ready's job). deploy/RUNBOOK.md, "Health".
 */
export const dynamic = "force-dynamic";

const startedAt = Date.now();

export function GET() {
  return Response.json({ status: "ok", uptimeS: Math.round((Date.now() - startedAt) / 1000) }, { headers: { "cache-control": "no-store" } });
}
