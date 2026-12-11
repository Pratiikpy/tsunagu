import { describe, expect, test } from "vitest";
import { createCoalescer } from "../lib/coalesce";
import { checkReadiness, publicChecks, readinessDetailAllowed, type ReadinessDeps } from "../lib/readiness";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("coalescer", () => {
  test("callers during a run share it; a caller inside the cooldown reuses it; after, a new run", async () => {
    let t = 0, runs = 0;
    const c = createCoalescer<number>({ cooldownMs: 5_000, waitMs: Infinity, now: () => t });
    const task = async () => { runs++; await sleep(20); return runs; };
    const [a, b] = await Promise.all([c.run("k", task), c.run("k", task)]);
    expect(runs).toBe(1);
    expect(a).toEqual({ settled: true, value: 1, shared: false });
    expect(b).toEqual({ settled: true, value: 1, shared: true });
    t = 4_000;
    expect(await c.run("k", task)).toMatchObject({ value: 1, shared: true });
    expect(runs).toBe(1);
    t = 10_000;
    expect(await c.run("k", task)).toMatchObject({ value: 2, shared: false });
    expect(await c.run("other", task)).toMatchObject({ value: 3 });
  });

  test("a slow run is abandoned by the caller after waitMs but finishes for the next one", async () => {
    let runs = 0;
    const c = createCoalescer<string>({ cooldownMs: 1_000, waitMs: 20 });
    const slow = async () => { runs++; await sleep(80); return "done"; };
    const started = Date.now();
    expect(await c.run("k", slow)).toEqual({ settled: false });
    expect(Date.now() - started).toBeLessThan(70);
    await sleep(100);
    expect(await c.run("k", slow)).toEqual({ settled: true, value: "done", shared: true });
    expect(runs).toBe(1);
  });

  test("a failure is shared too, never thrown at the caller", async () => {
    const c = createCoalescer<string>({ cooldownMs: 1_000, waitMs: Infinity });
    const r = await c.run("k", async () => { throw new Error("hub down"); });
    expect(r.settled && "error" in r && (r.error as Error).message).toBe("hub down");
  });

  test("the number of keys stays bounded", async () => {
    let t = 0;
    const c = createCoalescer<number>({ cooldownMs: 10, waitMs: Infinity, maxKeys: 3, now: () => t });
    for (let i = 0; i < 10; i++) { t += 100; await c.run(`k${i}`, async () => i); }
    expect(c.size).toBeLessThanOrEqual(3);
  });
});

function rpcFetch(answers: Record<string, unknown | ((init: RequestInit) => unknown)>): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    const method = JSON.parse(String(init?.body)).method as string;
    const a = answers[method];
    const v = typeof a === "function" ? (a as (i: RequestInit) => unknown)(init as RequestInit) : a;
    if (v instanceof Error) throw v;
    if (v === "hang") return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    return new Response(JSON.stringify(v), { status: 200 });
  }) as typeof fetch;
}

const NOW = Date.parse("2026-12-11T00:00:00Z");
const tip = (ageMs: number) => ({ jsonrpc: "2.0", id: 1, result: { timestamp: `0x${(NOW - ageMs).toString(16)}` } });
function deps(over: Partial<ReadinessDeps> = {}): ReadinessDeps {
  return {
    db: async () => [{ "?column?": 1 }],
    fetchImpl: rpcFetch({ node_info: { result: { pubkey: "02ab" } }, get_tip_header: tip(10_000) }),
    hubRpcUrl: "http://hub:8227", operatorToken: "secret-token", expectedNodeId: "02ab", ckbRpcUrl: "https://ckb",
    readHeartbeat: async () => JSON.stringify({ at: new Date(NOW - 5_000).toISOString(), lastJobAt: new Date(NOW - 10_000).toISOString(), pid: 1 }),
    now: () => NOW, timeoutMs: 50, ...over,
  };
}

describe("readiness", () => {
  test("all good: ready, every check ok", async () => {
    const r = await checkReadiness(deps());
    expect(r.status).toBe("ready");
    expect(Object.keys(r.checks)).toEqual(["database", "hub", "chain", "worker"]);
    expect(Object.values(r.checks).every((c) => c.ok)).toBe(true);
  });

  test("the hub is called with the operator token, and the token never appears in the answer", async () => {
    let auth = "";
    const r = await checkReadiness(deps({ fetchImpl: rpcFetch({ node_info: (i: RequestInit) => { auth = (i.headers as Record<string, string>).authorization ?? ""; return { result: { pubkey: "02ab" } }; }, get_tip_header: tip(0) }) }));
    expect(auth).toBe("Bearer secret-token");
    const text = JSON.stringify(r);
    for (const secret of ["secret-token", "http://hub:8227", "https://ckb", "02ab"]) expect(text).not.toContain(secret);
  });

  test("a database that hangs fails within the timeout as not ready", async () => {
    const r = await checkReadiness(deps({ db: () => new Promise(() => undefined) }));
    expect(r.status).toBe("not_ready");
    expect(r.checks.database).toMatchObject({ ok: false, reason: "no answer within 50 ms", required: true });
  });

  test("a driver error is reported without its own text (it may name a host)", async () => {
    const r = await checkReadiness(deps({ db: async () => { throw new Error("connect ECONNREFUSED db.internal:5432 user tsunagu"); } }));
    expect(r.checks.database?.reason).toBe("unreachable");
  });

  test("hub: hanging, refusing the token, unreachable, or a different node", async () => {
    expect((await checkReadiness(deps({ fetchImpl: rpcFetch({ node_info: "hang", get_tip_header: tip(0) }) }))).checks.hub?.reason).toBe("no answer within 50 ms");
    expect((await checkReadiness(deps({ fetchImpl: rpcFetch({ node_info: { error: { message: "Unauthorized" } }, get_tip_header: tip(0) }) }))).checks.hub?.reason).toBe("refused the operator token");
    expect((await checkReadiness(deps({ fetchImpl: rpcFetch({ node_info: new Error("ECONNREFUSED"), get_tip_header: tip(0) }) }))).checks.hub?.reason).toBe("unreachable");
    expect((await checkReadiness(deps({ fetchImpl: rpcFetch({ node_info: { result: { pubkey: "03ff" } }, get_tip_header: tip(0) }) }))).checks.hub?.reason).toBe("a different node answers than LSP_NODE_ID names");
    expect((await checkReadiness(deps({ operatorToken: undefined }))).checks.hub?.reason).toBe("not configured");
  });

  test("chain: a stale tip is not ready", async () => {
    const r = await checkReadiness(deps({ fetchImpl: rpcFetch({ node_info: { result: { pubkey: "02ab" } }, get_tip_header: tip(30 * 60_000) }) }));
    expect(r.status).toBe("not_ready");
    expect(r.checks.chain?.reason).toBe("tip is 30 minutes old");
  });

  test("a stalled worker degrades but does not take the app out, unless strict", async () => {
    const stale = deps({ readHeartbeat: async () => null });
    const r = await checkReadiness(stale);
    expect(r.status).toBe("degraded");
    expect(r.checks.worker).toMatchObject({ ok: false, reason: "no heartbeat file", required: false });
    expect((await checkReadiness(stale, true)).status).toBe("not_ready");
  });

  test("without a heartbeat setting the worker is not checked", async () => {
    const r = await checkReadiness(deps({ readHeartbeat: undefined }));
    expect(r.checks.worker).toBeUndefined();
    expect(r.status).toBe("ready");
  });
});

describe("what /api/ready tells a stranger (audit 06 follow-up, N10)", () => {
  test("through the proxy, only which checks passed; on the server itself or with no proxy, the reasons", () => {
    expect(readinessDetailAllowed("203.0.113.9", "true")).toBe(false);
    expect(readinessDetailAllowed(null, "true")).toBe(true);
    expect(readinessDetailAllowed("203.0.113.9", undefined)).toBe(true);
    const shown = publicChecks({ hub: { ok: false, ms: 2001, reason: "refused the operator token", required: true } });
    expect(shown).toEqual({ hub: { ok: false, required: true } });
  });
});
