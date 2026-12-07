import { describe, expect, test } from "vitest";
import pg from "pg";
import { connect } from "../src/index.js";

const URL = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";

describe("a pool whose idle connection the database drops", () => {
  test("reports it, keeps the process alive, and works on the next query", async () => {
    const lost: Error[] = [];
    const { pool } = connect(URL, (e) => lost.push(e));
    try {
      const pid = (await pool.query("select pg_backend_pid() as pid")).rows[0].pid as number;
      // The connection is now idle in the pool; the database ends it, as a restart would.
      const admin = new pg.Client({ connectionString: URL });
      await admin.connect();
      await admin.query("select pg_terminate_backend($1)", [pid]);
      await admin.end();
      for (let i = 0; i < 50 && lost.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
      expect(lost).toHaveLength(1);
      // Without a handler the pool's "error" event would have thrown: Node ends the process on it.
      expect((await pool.query("select 1 as one")).rows[0].one).toBe(1);
    } finally {
      await pool.end();
    }
  });
  test("with no handler named, a lost connection is still handled", () => {
    const { pool } = connect(URL);
    expect(pool.listenerCount("error")).toBe(1);
    return pool.end();
  });
});
