/**
 * Pool limits (audit 05, P2-3): no statement, no transaction left open and no wait for a connection
 * can hold the pool for ever. Unit tests read the settings; the DB tests prove Postgres applies them.
 */
import { describe, expect, test } from "vitest";
import { connect, poolSettings, POOL_DEFAULTS } from "../src/index.js";

const URL = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";

describe("poolSettings", () => {
  test("defaults when nothing is set", () => {
    expect(poolSettings({})).toEqual(POOL_DEFAULTS);
    expect(POOL_DEFAULTS.max).toBe(10);
    expect(POOL_DEFAULTS.statementTimeoutMs).toBeGreaterThan(0);
    expect(POOL_DEFAULTS.idleInTransactionMs).toBeGreaterThan(POOL_DEFAULTS.statementTimeoutMs);
    expect(POOL_DEFAULTS.connectTimeoutMs).toBeGreaterThan(0);
  });
  test("reads each setting from the environment", () => {
    expect(poolSettings({ DB_POOL_MAX: "25", DB_STATEMENT_TIMEOUT_MS: "5000", DB_IDLE_IN_TRANSACTION_MS: "9000", DB_CONNECT_TIMEOUT_MS: "2000" }))
      .toEqual({ max: 25, statementTimeoutMs: 5000, idleInTransactionMs: 9000, connectTimeoutMs: 2000 });
  });
  test("a malformed or zero value falls back to the default rather than switching a limit off", () => {
    expect(poolSettings({ DB_POOL_MAX: "0", DB_STATEMENT_TIMEOUT_MS: "abc", DB_IDLE_IN_TRANSACTION_MS: "-5", DB_CONNECT_TIMEOUT_MS: "1.5" })).toEqual(POOL_DEFAULTS);
  });
});

describe("a pool made by connect()", () => {
  test("sets both timeouts on every connection", async () => {
    const { pool } = connect(URL, undefined, { ...POOL_DEFAULTS, statementTimeoutMs: 1234, idleInTransactionMs: 5678 });
    try {
      expect((await pool.query("show statement_timeout")).rows[0].statement_timeout).toBe("1234ms");
      expect((await pool.query("show idle_in_transaction_session_timeout")).rows[0].idle_in_transaction_session_timeout).toBe("5678ms");
    } finally {
      await pool.end();
    }
  });
  test("cancels a statement that runs past its limit", async () => {
    const { pool } = connect(URL, undefined, { ...POOL_DEFAULTS, statementTimeoutMs: 200 });
    try {
      await expect(pool.query("select pg_sleep(2)")).rejects.toMatchObject({ code: "57014" });
      expect((await pool.query("select 1 as one")).rows[0].one).toBe(1);
    } finally {
      await pool.end();
    }
  });
  test("ends a transaction left idle past its limit, and the pool carries on", async () => {
    const lost: Error[] = [];
    const { pool } = connect(URL, (e) => lost.push(e), { ...POOL_DEFAULTS, idleInTransactionMs: 300 });
    try {
      const client = await pool.connect();
      client.on("error", (e: Error) => lost.push(e));
      await client.query("begin");
      await new Promise((r) => setTimeout(r, 900));
      await expect(client.query("select 1")).rejects.toBeTruthy();
      client.release(true);
      expect((await pool.query("select 1 as one")).rows[0].one).toBe(1);
    } finally {
      await pool.end();
    }
  });
  test("a wait for a free connection gives up instead of hanging", async () => {
    const { pool } = connect(URL, undefined, { ...POOL_DEFAULTS, max: 1, connectTimeoutMs: 300 });
    const held = await pool.connect();
    try {
      const started = Date.now();
      await expect(pool.connect()).rejects.toThrow(/timeout/i);
      expect(Date.now() - started).toBeLessThan(3000);
    } finally {
      held.release();
      await pool.end();
    }
  });
});
