/**
 * The worker's heartbeat (deploy/RUNBOOK.md, "Health"). With WORKER_HEARTBEAT_FILE set, the
 * worker rewrites that file every HEARTBEAT_EVERY_MS with when it last wrote and when a job last
 * finished. The web app's /api/ready and the worker's compose healthcheck read it
 * (judgeHeartbeat in @tsunagu/notify/ops). The file is replaced by rename, so a reader never sees
 * half of it. Without the setting this does nothing.
 */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Heartbeat } from "@tsunagu/notify/ops";

export const HEARTBEAT_EVERY_MS = 15_000;

export interface HeartbeatWriter {
  /** A job finished; recorded on the next write. */
  jobSettled(): void;
  /** Write now (also done on the timer). */
  write(): void;
  stop(): void;
}

export function heartbeatBody(now: Date, lastJobAt: Date | null, pid: number): Heartbeat {
  return { at: now.toISOString(), lastJobAt: lastJobAt ? lastJobAt.toISOString() : null, pid };
}

export function startHeartbeat(path: string | undefined, onError: (reason: string) => void, everyMs = HEARTBEAT_EVERY_MS): HeartbeatWriter {
  if (!path) return { jobSettled() {}, write() {}, stop() {} };
  let lastJobAt: Date | null = null;
  let failing = false;
  const write = () => {
    try {
      mkdirSync(dirname(path), { recursive: true });
      const tmp = `${path}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(heartbeatBody(new Date(), lastJobAt, process.pid)));
      renameSync(tmp, path);
      failing = false;
    } catch (e) {
      // Reported once per run of failures, not every 15 s.
      if (!failing) onError(e instanceof Error ? e.message : String(e));
      failing = true;
    }
  };
  write();
  const timer = setInterval(write, everyMs);
  return {
    jobSettled() { lastJobAt = new Date(); },
    write,
    stop() { clearInterval(timer); },
  };
}
