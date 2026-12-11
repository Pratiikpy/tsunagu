/**
 * One clock for presence (audit 05, P3-7): "seen in the last 25 s" is written and judged on the
 * database's clock, so a web host and a worker host whose clocks differ agree on who is connected.
 */
import { afterEach, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { schema } from "@tsunagu/db";
import { dbNow, isConnected, setDbClockOffsetForTest, syncDbClock } from "../src/index.js";

const URL = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";

afterEach(() => setDbClockOffsetForTest(0));

describe("presence on the database's clock", () => {
  test("a host whose clock runs 40 s fast still sees a pocket seen 10 s ago (database time) as connected", () => {
    const dbTime = Date.now() - 40_000; // this host is 40 s ahead of the database
    setDbClockOffsetForTest(-40_000);
    const seen = new Date(dbTime - 10_000);
    expect(isConnected({ lastSeenAt: seen })).toBe(true);
    // Judged on this host's own clock it would have read as away.
    expect(isConnected({ lastSeenAt: seen }, Date.now())).toBe(false);
  });
  test("syncDbClock measures the offset against the real database", async () => {
    // The dev database runs in a container whose clock was measured 2.4 s off this host's: the very
    // skew this guards against. The offset must match an independent reading of it.
    const pool = new pg.Pool({ connectionString: URL });
    try {
      const offset = await syncDbClock(drizzle(pool, { schema }));
      const t0 = Date.now();
      const r = await pool.query("select extract(epoch from clock_timestamp()) * 1000 as ms");
      const independent = Number(r.rows[0].ms) - (t0 + Date.now()) / 2;
      expect(Math.abs(offset - independent)).toBeLessThan(500);
      expect(Math.abs(dbNow() - Date.now() - offset)).toBeLessThan(5);
    } finally {
      await pool.end();
    }
  });
});
