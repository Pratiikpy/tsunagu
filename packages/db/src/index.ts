import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as base from "./schema.js";
import * as features from "./schema-features.js";
import * as extras from "./schema-extras.js";

const schema = { ...base, ...features, ...extras };

export * from "./schema.js";
export * from "./schema-features.js";
export { schema };

/** Where a lost idle connection is reported when the caller names nowhere else: one JSON line. */
function reportLostConnection(e: Error): void {
  process.stderr.write(`${JSON.stringify({ level: "error", event: "db_idle_connection_lost", at: new Date().toISOString(), message: e.message })}
`);
}

/**
 * A connection the database drops while it sits idle in the pool (a database restart, a network
 * blip) surfaces as an "error" event on the pool, and an unhandled one ends the whole process: on
 * 7 Dec a Postgres restart took the worker down this way. The pool replaces the connection on its
 * next use, so the event is reported and nothing else is needed.
 */
export function connect(databaseUrl: string, onLostConnection: (e: Error) => void = reportLostConnection) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
  pool.on("error", onLostConnection);
  return { db: drizzle(pool, { schema }), pool };
}
export * from "./schema-extras.js";
