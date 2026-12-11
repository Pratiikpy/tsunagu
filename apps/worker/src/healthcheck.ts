/**
 * The worker container's healthcheck: `node apps/worker/dist/healthcheck.js`. Exits 0 when the
 * heartbeat file (WORKER_HEARTBEAT_FILE) is fresh and a job finished recently, 1 otherwise, and
 * prints why.
 */
import { readFileSync } from "node:fs";
import { judgeHeartbeat } from "@tsunagu/notify/ops";

const path = process.env.WORKER_HEARTBEAT_FILE?.trim();
if (!path) {
  process.stdout.write("WORKER_HEARTBEAT_FILE is not set; nothing to check\n");
  process.exit(0);
}
let raw: string | null;
try { raw = readFileSync(path, "utf8"); } catch { raw = null; }
const verdict = judgeHeartbeat(raw, Date.now());
process.stdout.write(verdict.ok ? `ok: heartbeat ${Math.round(verdict.ageMs / 1000)} s old\n` : `unhealthy: ${verdict.reason}\n`);
process.exit(verdict.ok ? 0 : 1);
