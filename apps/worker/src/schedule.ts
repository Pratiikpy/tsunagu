/**
 * A tiny in-process scheduler: each job runs on its own interval, never overlaps itself, and a
 * failure is logged without stopping the others. Jobs are idempotent (LLD §7), so a restart or a
 * second worker only repeats harmless work.
 */
export interface Job {
  readonly name: string;
  readonly everyMs: number;
  run(): Promise<Record<string, unknown> | undefined>;
}

export type Logger = (level: "info" | "error", event: string, detail: Record<string, unknown>) => void;

/**
 * `onSettled` is told each time a job finishes, whether it succeeded or failed: the worker's
 * heartbeat records it, so readiness can tell a live scheduler from a stuck one.
 */
export function startJobs(jobs: readonly Job[], log: Logger, onSettled?: (job: string, ok: boolean) => void): { stop(): Promise<void> } {
  const running = new Map<string, Promise<void>>();
  const timers: ReturnType<typeof setInterval>[] = [];
  let stopped = false;

  const tick = (job: Job) => {
    if (stopped || running.has(job.name)) return; // never overlap the same job
    const started = Date.now();
    const p = job.run()
      .then((detail) => {
        if (detail && Object.values(detail).some((v) => v !== 0)) log("info", job.name, { ms: Date.now() - started, ...detail });
        onSettled?.(job.name, true);
      })
      .catch((e: unknown) => {
        log("error", job.name, { error: e instanceof Error ? e.message : String(e) });
        onSettled?.(job.name, false);
      })
      .finally(() => running.delete(job.name));
    running.set(job.name, p);
  };

  for (const job of jobs) {
    tick(job);
    timers.push(setInterval(() => tick(job), job.everyMs));
  }
  return {
    async stop() {
      stopped = true;
      for (const t of timers) clearInterval(t);
      await Promise.all(running.values());
    },
  };
}
