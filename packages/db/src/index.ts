import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as base from "./schema.js";
import * as features from "./schema-features.js";
import * as ops from "./schema-ops.js";
import * as keepsakeTables from "./schema-keepsakes.js";
import * as extras from "./schema-extras.js";

const schema = { ...base, ...keepsakeTables, ...features, ...ops, ...extras };

export * from "./schema.js";
export * from "./schema-features.js";
export * from "./schema-ops.js";
export * from "./schema-keepsakes.js";
export * from "./schema-extras.js";
export { schema };

/** Where a lost idle connection is reported when the caller names nowhere else: one JSON line. */
function reportLostConnection(e: Error): void {
  process.stderr.write(`${JSON.stringify({ level: "error", event: "db_idle_connection_lost", at: new Date().toISOString(), message: e.message })}
`);
}

/** The pool's limits (audit 05, P2-3). Every one has a bound: none can be switched off by a setting. */
export interface PoolSettings {
  /** Connections in the pool (DB_POOL_MAX). */
  readonly max: number;
  /** A statement running longer is cancelled (DB_STATEMENT_TIMEOUT_MS). Waiting on a lock counts. */
  readonly statementTimeoutMs: number;
  /** A transaction left open with nothing running for longer is ended by Postgres (DB_IDLE_IN_TRANSACTION_MS). */
  readonly idleInTransactionMs: number;
  /** Waiting longer for a free connection, or to open one, fails instead of hanging (DB_CONNECT_TIMEOUT_MS). */
  readonly connectTimeoutMs: number;
}

/**
 * Every query Tsunagu runs is a few indexed rows; the slowest (the operator's numbers) takes well
 * under a second on the dev data. 30 s therefore only catches a statement that is stuck. No code
 * keeps a transaction open across a hub or chain call (ADR-122, ADR-200), so 60 s idle in a
 * transaction means a leak, and Postgres ends it rather than letting it hold locks and a connection.
 */
export const POOL_DEFAULTS: PoolSettings = { max: 10, statementTimeoutMs: 30_000, idleInTransactionMs: 60_000, connectTimeoutMs: 10_000 };

function positiveInt(raw: string | undefined, fallback: number): number {
  const v = raw?.trim();
  return v && /^\d+$/.test(v) && Number(v) > 0 ? Number(v) : fallback;
}

/** The pool's limits from the environment; a missing, malformed or zero value keeps the default. */
export function poolSettings(env: NodeJS.ProcessEnv = process.env): PoolSettings {
  return {
    max: positiveInt(env.DB_POOL_MAX, POOL_DEFAULTS.max),
    statementTimeoutMs: positiveInt(env.DB_STATEMENT_TIMEOUT_MS, POOL_DEFAULTS.statementTimeoutMs),
    idleInTransactionMs: positiveInt(env.DB_IDLE_IN_TRANSACTION_MS, POOL_DEFAULTS.idleInTransactionMs),
    connectTimeoutMs: positiveInt(env.DB_CONNECT_TIMEOUT_MS, POOL_DEFAULTS.connectTimeoutMs),
  };
}

/**
 * A connection the database drops while it sits idle in the pool (a database restart, a network
 * blip) surfaces as an "error" event on the pool, and an unhandled one ends the whole process: on
 * 7 Dec a Postgres restart took the worker down this way. The pool replaces the connection on its
 * next use, so the event is reported and nothing else is needed. A transaction Postgres ends for
 * sitting idle too long surfaces the same way.
 */
export function connect(databaseUrl: string, onLostConnection: (e: Error) => void = reportLostConnection, settings: PoolSettings = poolSettings()) {
  const pool = new pg.Pool({
    connectionString: databaseUrl, max: settings.max, connectionTimeoutMillis: settings.connectTimeoutMs,
    statement_timeout: settings.statementTimeoutMs, idle_in_transaction_session_timeout: settings.idleInTransactionMs,
  });
  pool.on("error", onLostConnection);
  return { db: drizzle(pool, { schema }), pool, settings };
}

export { withSessionLock } from "./session-lock.js";
