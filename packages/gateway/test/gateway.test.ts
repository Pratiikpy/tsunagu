import { describe, expect, test } from "vitest";
import { boundedIndexerParams, createGateway, HubError, isTokenRefusal, MAX_INDEXER_PAGE } from "../src/index.js";

type Call = { url: string; auth: string | null; body: { method: string; params: unknown[] } };

function fakeHub(responses: Array<object | "hang">) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get("authorization"), body: JSON.parse(String(init.body)) });
    const next = responses.shift() ?? { result: null };
    if (next === "hang") {
      return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    }
    return new Response(JSON.stringify(next), { status: 200 });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const base = { hubRpcUrl: "http://hub", operatorToken: "OPERATOR", ckbRpcUrl: "http://ckb", devChain: false };

describe("who failed", () => {
  test("a CKB node that is down is named as the CKB node, not the hub (QA area F, finding 12)", async () => {
    const down = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
    const g = createGateway({ ...base, fetchImpl: down });
    await expect(g.ckb("get_tip_header", [])).rejects.toThrow("get_tip_header: CKB node unreachable");
    await expect(g.hubStatus()).rejects.toThrow("lsp_get_status: hub unreachable");
  });
});

describe("hub gateway", () => {
  test("tenant calls forward the caller's own token, never the operator's", async () => {
    const hub = fakeHub([{ result: { channels: [] } }]);
    const g = createGateway({ ...base, fetchImpl: hub.fetchImpl });
    await g.tenant("list_channels", [{}], "TENANT");
    expect(hub.calls[0]).toMatchObject({ url: "http://hub", auth: "Bearer TENANT", body: { method: "list_channels" } });
  });

  test("operator-only and unknown methods are refused before any network call", async () => {
    const hub = fakeHub([]);
    const g = createGateway({ ...base, fetchImpl: hub.fetchImpl });
    for (const m of ["lsp_register_tenant", "lsp_evict_tenant", "open_channel", "shutdown_channel_force", "connect_peer"]) {
      await expect(g.tenant(m, [], "TENANT")).rejects.toMatchObject({ code: "not_allowed" });
    }
    await expect(g.tenant("list_channels", [], "")).rejects.toMatchObject({ code: "not_allowed" });
    expect(hub.calls).toHaveLength(0);
  });

  test("chain-mining methods exist only on the development chain", async () => {
    const prod = createGateway({ ...base, fetchImpl: fakeHub([]).fetchImpl });
    await expect(prod.ckb("generate_epochs", ["0x1"])).rejects.toMatchObject({ code: "not_allowed" });
    const devHub = fakeHub([{ result: "0x1" }]);
    const dev = createGateway({ ...base, devChain: true, fetchImpl: devHub.fetchImpl });
    await dev.ckb("generate_epochs", ["0x1"]);
    expect(devHub.calls[0]!.url).toBe("http://ckb");
  });

  test("the dev funding fixture exists only on the development chain", () => {
    expect(createGateway({ ...base, devFixtureRpcUrl: "http://node1" }).dev).toBeNull();
    expect(createGateway({ ...base, devChain: true, devFixtureRpcUrl: "http://node1" }).dev).not.toBeNull();
  });

  test("operator functions use the operator credential", async () => {
    const hub = fakeHub([{ result: { tenant_id: "t" } }]);
    const g = createGateway({ ...base, fetchImpl: hub.fetchImpl });
    await g.ensureTenant("t");
    expect(hub.calls[0]).toMatchObject({ auth: "Bearer OPERATOR", body: { method: "lsp_ensure_tenant", params: [{ tenant_id: "t" }] } });
  });

  test("a transient authorization timeout is retried; a real error is not", async () => {
    const hub = fakeHub([{ error: { code: -32999, message: "Unauthorized: Biscuit authorization timed out" } }, { result: 7 }]);
    const g = createGateway({ ...base, fetchImpl: hub.fetchImpl });
    expect(await g.tenant("get_invoice", [{}], "T")).toBe(7);
    expect(hub.calls).toHaveLength(2);
    const hub2 = fakeHub([{ error: { code: -32000, message: "invoice not found" } }]);
    const g2 = createGateway({ ...base, fetchImpl: hub2.fetchImpl });
    await expect(g2.tenant("get_invoice", [{}], "T")).rejects.toMatchObject({ code: -32000 });
    expect(hub2.calls).toHaveLength(1);
  });

  test("only the Biscuit timeout is resent: a write whose answer timed out some other way is never replayed (audit 09 P3-1)", async () => {
    const hub = fakeHub([{ error: { code: -32000, message: "send_payment: payment session timed out" } }, { result: 1 }]);
    const g = createGateway({ ...base, fetchImpl: hub.fetchImpl });
    await expect(g.tenant("send_payment", [{}], "T")).rejects.toThrow("timed out");
    expect(hub.calls).toHaveLength(1);
  });

  test("a refused token is told apart from a Biscuit check that ran out of time (P1-6)", () => {
    expect(isTokenRefusal("get_payment: Unauthorized")).toBe(true);
    expect(isTokenRefusal("get_payment: Unauthorized: Biscuit authorization timed out")).toBe(false);
    expect(isTokenRefusal("get_payment: Unauthorized: Biscuit authorization generated too many facts")).toBe(false);
    expect(isTokenRefusal("invoice not found")).toBe(false);
  });

  test("an eviction the hub refuses for unfinished deliveries is reported, then still thrown (ADR-157)", async () => {
    const hub = fakeHub([{ error: { code: -32000, message: "tenant t1 has unfinished hosted payment deliveries" } }, { error: { code: -32000, message: "tenant t2 is not registered" } }]);
    const refused: string[] = [];
    const g = createGateway({ ...base, fetchImpl: hub.fetchImpl, onEvictRefused: (id) => refused.push(id) });
    await expect(g.evictTenant("t1")).rejects.toThrow("unfinished");
    await expect(g.evictTenant("t2")).rejects.toThrow("not registered");
    expect(refused).toEqual(["t1"]);
  });

  test("a hung hub times out with a clear error, after a read's retries", async () => {
    const hub = fakeHub(["hang", "hang", "hang", "hang"]);
    const g = createGateway({ ...base, timeoutMs: 50, fetchImpl: hub.fetchImpl });
    await expect(g.tenant("get_invoice", [{}], "T")).rejects.toBeInstanceOf(HubError);
    expect(hub.calls).toHaveLength(4);
  });
  test("a hung hub on a write fails at once (a write is never repeated blindly)", async () => {
    const hub = fakeHub(["hang", "hang"]);
    const g = createGateway({ ...base, timeoutMs: 50, fetchImpl: hub.fetchImpl });
    await expect(g.tenant("send_payment", [{}], "T")).rejects.toBeInstanceOf(HubError);
    expect(hub.calls).toHaveLength(1);
  });
  test("a funding opening may take longer than ordinary calls, and is sent once", async () => {
    let calls = 0;
    const slow = (async (_url: string, init: RequestInit) => {
      calls++;
      await new Promise((r, reject) => {
        const t = setTimeout(r, 200);
        init.signal?.addEventListener("abort", () => { clearTimeout(t); reject(Object.assign(new Error("aborted"), { name: "AbortError" })); });
      });
      return new Response(JSON.stringify({ result: { channel_id: "0x1" } }), { status: 200 });
    }) as typeof fetch;
    const g = createGateway({ ...base, timeoutMs: 50, fetchImpl: slow });
    await expect(g.tenant("open_channel_with_external_funding", [{}], "T")).resolves.toEqual({ channel_id: "0x1" });
    expect(calls).toBe(1);
    // An ordinary write with the same delay still times out at the ordinary limit.
    await expect(g.tenant("send_payment", [{}], "T")).rejects.toMatchObject({ code: "timeout" });
  });
});

describe("interrupted openings", () => {
  test("an opening the hub says to retry is resent identically until it answers", async () => {
    const interrupted = { error: { code: -32000, message: "tenant opening interrupted; retry the same request: timeout" } };
    const hub = fakeHub([interrupted, interrupted, { result: { channel_id: "0x9" } }]);
    const g = createGateway({ ...base, resumeWaitMs: 1, fetchImpl: hub.fetchImpl });
    await expect(g.tenant("open_channel_with_external_funding", [{ k: 1 }], "T")).resolves.toEqual({ channel_id: "0x9" });
    expect(hub.calls).toHaveLength(3);
    expect(new Set(hub.calls.map((c) => JSON.stringify(c.body.params))).size).toBe(1);
  });
  test("one request stops resending once its time budget is spent, and passes the hub's answer on", async () => {
    const interrupted = { error: { code: -32000, message: "tenant opening interrupted; retry the same request: timeout" } };
    const hub = fakeHub(Array.from({ length: 6 }, () => interrupted));
    const slow: typeof fetch = async (...args) => { await new Promise((r) => setTimeout(r, 40)); return hub.fetchImpl(...args); };
    const g = createGateway({ ...base, resumeWaitMs: 1, resumeBudgetMs: 100, fetchImpl: slow });
    await expect(g.tenant("open_channel_with_external_funding", [{}], "T")).rejects.toThrow(/retry the same request/);
    expect(hub.calls.length).toBeGreaterThanOrEqual(2);
    expect(hub.calls.length).toBeLessThanOrEqual(3);
  });
  test("other opening failures are not resent", async () => {
    const hub = fakeHub([{ error: { code: -32000, message: "capacity not enough" } }]);
    const g = createGateway({ ...base, resumeWaitMs: 1, fetchImpl: hub.fetchImpl });
    await expect(g.tenant("open_channel_with_external_funding", [{}], "T")).rejects.toThrow("capacity not enough");
    expect(hub.calls).toHaveLength(1);
  });
});

describe("HubError identity", () => {
  test("is recognised by name, so a copy from another bundle chunk still matches", () => {
    const foreign = Object.assign(new Error("lsp_ensure_tenant: active tenant limit 64 reached"), { name: "HubError" });
    expect(foreign instanceof HubError).toBe(true);
    expect(new Error("x") instanceof HubError).toBe(false);
    expect(new HubError("timeout", "t") instanceof HubError).toBe(true);
  });
});

describe("chain reads", () => {
  test("retries a garbled answer from the CKB RPC, then returns the result", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      if (calls < 3) return new Response("<html>bad gateway</html>", { status: 502 });
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x10" }));
    }) as unknown as typeof fetch;
    const g = createGateway({ ...base, fetchImpl });
    await expect(g.ckb("get_tip_block_number", [])).resolves.toBe("0x10");
    expect(calls).toBe(3);
  });
  test("never retries a method that is not allowed", async () => {
    let calls = 0;
    const fetchImpl = (async () => { calls++; return new Response("{}"); }) as unknown as typeof fetch;
    const g = createGateway({ ...base, fetchImpl });
    await expect(g.ckb("send_transaction", [])).rejects.toThrow("not available");
    expect(calls).toBe(0);
  });
});

describe("tenant reads and writes", () => {
  test("a tenant read is retried after a network failure; a write is not", async () => {
    let calls = 0;
    const flaky = (async () => { calls++; if (calls === 1) return new Response("<html>bad gateway</html>", { status: 502 }); return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ok: true } })); }) as unknown as typeof fetch;
    const g = createGateway({ ...base, fetchImpl: flaky });
    await expect(g.tenant("get_payment", [{}], "TOKEN")).resolves.toEqual({ ok: true });
    expect(calls).toBe(2);
    calls = 0;
    const g2 = createGateway({ ...base, fetchImpl: flaky });
    await expect(g2.tenant("send_payment", [{}], "TOKEN")).rejects.toThrow();
    expect(calls).toBe(1);
  });
});

describe("bounds on what a signed-in caller can ask of the hub and the CKB node (audit 06, L5, L6)", () => {
  test("an indexer page is capped at MAX_INDEXER_PAGE rows; smaller pages and other methods pass as sent", async () => {
    expect(boundedIndexerParams("get_cells", [{}, "asc", "0xffffffff", "0xcursor"])).toEqual([{}, "asc", `0x${MAX_INDEXER_PAGE.toString(16)}`, "0xcursor"]);
    expect(boundedIndexerParams("get_transactions", [{}, "asc", 1_000_000])[2]).toBe(`0x${MAX_INDEXER_PAGE.toString(16)}`);
    expect(boundedIndexerParams("get_cells", [{}, "asc", "0x64"])[2]).toBe("0x64");
    expect(boundedIndexerParams("get_live_cell", [{}, true, "0xffffffff"])[2]).toBe("0xffffffff");
    const hub = fakeHub([{ result: { objects: [] } }]);
    const g = createGateway({ ...base, fetchImpl: hub.fetchImpl });
    await g.ckb("get_cells", [{}, "asc", "0x100000"]);
    expect(hub.calls[0]!.body.params[2]).toBe("0x3e8");
  });

  test("the hub's list of every channel is read once for many channel lookups", async () => {
    const hub = fakeHub([{ result: { channels: [{ channel_id: "0xa", state: { state_name: "Closed" } }, { channel_id: "0xb", state: { state_name: "ChannelReady" } }] } }]);
    const g = createGateway({ ...base, fetchImpl: hub.fetchImpl });
    expect(await g.hubChannelState("0xa")).toBe("Closed");
    expect(await g.hubChannelState("0xb")).toBe("ChannelReady");
    expect(await g.hubChannelState("0xc")).toBeNull();
    expect(hub.calls).toHaveLength(1);
  });

  test("revoking a tenant's tokens is an operator call naming the tenant", async () => {
    const hub = fakeHub([{ result: { tenant_id: "t1", token_epoch: 2 } }]);
    const g = createGateway({ ...base, fetchImpl: hub.fetchImpl });
    await expect(g.revokeTenantTokens("t1")).resolves.toEqual({ tenant_id: "t1", token_epoch: 2 });
    expect(hub.calls[0]).toMatchObject({ auth: "Bearer OPERATOR", body: { method: "lsp_revoke_tenant_tokens", params: [{ tenant_id: "t1" }] } });
    await expect(g.tenant("lsp_revoke_tenant_tokens", [{ tenant_id: "t1" }], "TENANT")).rejects.toMatchObject({ code: "not_allowed" });
  });
});
