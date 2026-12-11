/**
 * Build a migration's indexes without blocking writes (audit 05, P3-10; ADR-206). Drizzle runs each
 * migration in a transaction, where `CREATE INDEX CONCURRENTLY` is not allowed, so on a large table an
 * index migration would lock its table for as long as the build takes. Run this first, against the
 * live database: it builds each index the migration declares with CONCURRENTLY IF NOT EXISTS, one at
 * a time, outside any transaction. The migration's own statements then find them built (every new
 * index migration writes `CREATE [UNIQUE] INDEX IF NOT EXISTS`, so it is a no-op there).
 *
 *   node --experimental-strip-types src/concurrent-indexes.ts migrations/0072_example.sql
 */
import { readFileSync } from "node:fs";

/** The CREATE INDEX statements of a migration, rewritten to build concurrently and only if missing. */
export function concurrentIndexStatements(migrationSql: string): string[] {
  return migrationSql.split("--> statement-breakpoint")
    .map((s) => s.trim().replace(/;\s*$/, ""))
    .filter((s) => /^CREATE\s+(UNIQUE\s+)?INDEX\b/i.test(s))
    .map((s) => s
      .replace(/^CREATE\s+(UNIQUE\s+)?INDEX\s+(CONCURRENTLY\s+)?(IF\s+NOT\s+EXISTS\s+)?/i, (_m, unique: string | undefined) => `CREATE ${unique ? "UNIQUE " : ""}INDEX CONCURRENTLY IF NOT EXISTS `));
}

async function main(): Promise<void> {
  const file = process.argv[2];
  const url = process.env.DATABASE_URL;
  if (!file || !url) throw new Error("usage: DATABASE_URL=… node --experimental-strip-types src/concurrent-indexes.ts <migration.sql>");
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: url, statement_timeout: 0 });
  await client.connect();
  try {
    for (const statement of concurrentIndexStatements(readFileSync(file, "utf8"))) {
      process.stdout.write(`${statement}\n`);
      await client.query(statement);
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && /concurrent-indexes\.ts$/.test(process.argv[1])) await main();
