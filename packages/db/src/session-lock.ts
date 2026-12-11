import type pg from "pg";

/**
 * Run `work` while this process holds a Postgres session-level advisory lock on a connection of its
 * own (ADR-200). Unlike a lock taken inside a transaction, nothing is left "idle in transaction"
 * while `work` waits on a chain or a hub, so the pool's idle-in-transaction limit never ends it, and
 * whatever `work` writes through the ordinary pool is committed as it goes. The lock is released
 * when `work` finishes or throws; if the connection itself is lost, Postgres releases it.
 *
 * Waiting for the lock counts against the pool's statement timeout, so a holder that never lets go
 * makes the next caller fail (`57014`) instead of queueing for ever.
 */
export async function withSessionLock<T>(pool: pg.Pool, key: number, work: () => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [key]);
  } catch (e) {
    client.release();
    throw e;
  }
  try {
    return await work();
  } finally {
    // A failed unlock leaves the connection in doubt: it is destroyed, which releases the lock too.
    await client.query("select pg_advisory_unlock($1)", [key]).then(() => client.release(), (e: Error) => client.release(e));
  }
}
