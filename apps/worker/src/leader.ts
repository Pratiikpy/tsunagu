/**
 * One worker at a time (audit 05, P2-12). Every job assumes it is the only runner: two replicas would
 * run each job twice, and the in-process throttle on waking away payers would stop working across
 * them. The worker holds a Postgres session-level advisory lock on a connection of its own for as long
 * as it runs; a second worker waits, checking again, and takes over when the first one's connection
 * ends (a crash, a stop, a lost database connection all release it).
 */
import type pg from "pg";

/** The advisory lock key: "tsnw" (Tsunagu worker). */
export const WORKER_LOCK_KEY = 0x74_73_6e_77;

export interface Leadership {
  /** Release the lock and its connection (on a clean stop). */
  release(): Promise<void>;
}

/**
 * Wait until this process holds the worker lock, checking every `retryMs`. `onWaiting` is told each
 * time another worker still holds it. If the lock's connection is lost later, `onLost` is called: the
 * caller stops, since another worker may take over.
 */
export async function becomeLeader(pool: pg.Pool, o: { retryMs?: number; onWaiting?: () => void; onLost?: (e: Error) => void; signal?: AbortSignal; key?: number } = {}): Promise<Leadership> {
  const retryMs = o.retryMs ?? 30_000;
  // Tests pass their own key, so a worker running against the same database never blocks them.
  const key = o.key ?? WORKER_LOCK_KEY;
  for (;;) {
    if (o.signal?.aborted) throw new Error("stopped before becoming the worker");
    const client = await pool.connect();
    let held = false;
    try {
      const r = await client.query<{ ok: boolean }>("select pg_try_advisory_lock($1) as ok", [key]);
      held = r.rows[0]?.ok === true;
    } finally {
      if (!held) client.release();
    }
    if (held) {
      client.on("error", (e: Error) => o.onLost?.(e));
      return {
        async release() {
          await client.query("select pg_advisory_unlock($1)", [key]).catch(() => undefined);
          client.release();
        },
      };
    }
    o.onWaiting?.();
    await new Promise((res) => setTimeout(res, retryMs));
  }
}
