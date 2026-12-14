/** One worker at a time (audit 05, P2-12), against the dev Postgres: the lock is per database server. */
import { describe, expect, test } from "vitest";
import pg from "pg";
import { becomeLeader } from "../src/leader.js";

/** Its own lock key: the dev worker may be running against the same database and holding the real one. */
const KEY = 0x74_65_73_74;
const URL = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";

describe("the worker lock", () => {
  test("a second worker waits while the first holds it, and takes over once it is released", async () => {
    const a = new pg.Pool({ connectionString: URL, max: 2 });
    const b = new pg.Pool({ connectionString: URL, max: 2 });
    try {
      const first = await becomeLeader(a, { retryMs: 20, key: KEY });
      let waited = 0;
      const stop = new AbortController();
      const second = becomeLeader(b, { retryMs: 20, key: KEY, onWaiting: () => { waited++; }, signal: stop.signal });
      await new Promise((r) => setTimeout(r, 150));
      expect(waited).toBeGreaterThan(1);
      await first.release();
      const took = await second;
      await took.release();
    } finally {
      await a.end();
      await b.end();
    }
  });
});
