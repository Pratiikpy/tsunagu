/** The session lock behind the keepsake issuer's chain work (ADR-200), against the dev Postgres. */
import { describe, expect, test } from "vitest";
import { connect, POOL_DEFAULTS, withSessionLock } from "../src/index.js";

const URL = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const KEY = 0x7465_7374; // "test"
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("withSessionLock", () => {
  test("two holders run one after the other, across pools (processes)", async () => {
    const a = connect(URL), b = connect(URL);
    const order: string[] = [];
    try {
      let aHolds!: () => void;
      const held = new Promise<void>((r) => { aHolds = r; });
      await Promise.all([
        withSessionLock(a.pool, KEY, async () => { order.push("a-in"); aHolds(); await sleep(300); order.push("a-out"); }),
        held.then(() => withSessionLock(b.pool, KEY, async () => { order.push("b-in"); order.push("b-out"); })),
      ]);
      expect(order).toEqual(["a-in", "a-out", "b-in", "b-out"]);
    } finally {
      await a.pool.end(); await b.pool.end();
    }
  });
  test("work that waits longer than the idle-in-transaction limit is not ended: no transaction is open", async () => {
    const { pool } = connect(URL, undefined, { ...POOL_DEFAULTS, idleInTransactionMs: 200 });
    try {
      const result = await withSessionLock(pool, KEY, async () => { await sleep(600); return (await pool.query("select 7 as n")).rows[0].n as number; });
      expect(result).toBe(7);
    } finally {
      await pool.end();
    }
  });
  test("the lock is released when the work throws", async () => {
    const { pool } = connect(URL);
    try {
      await expect(withSessionLock(pool, KEY, async () => { throw new Error("boom"); })).rejects.toThrow("boom");
      const free = await pool.query("select pg_try_advisory_lock($1) as ok", [KEY]);
      expect(free.rows[0].ok).toBe(true);
      await pool.query("select pg_advisory_unlock_all()");
    } finally {
      await pool.end();
    }
  });
  test("a waiter gives up at the statement timeout instead of queueing for ever", async () => {
    const holder = connect(URL), waiter = connect(URL, undefined, { ...POOL_DEFAULTS, statementTimeoutMs: 200 });
    let release!: () => void;
    const held = withSessionLock(holder.pool, KEY, () => new Promise<void>((r) => { release = r; }));
    try {
      await sleep(100);
      await expect(withSessionLock(waiter.pool, KEY, async () => "never")).rejects.toMatchObject({ code: "57014" });
    } finally {
      release(); await held;
      await holder.pool.end(); await waiter.pool.end();
    }
  });
});
