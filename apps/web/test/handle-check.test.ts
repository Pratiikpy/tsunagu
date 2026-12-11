import { describe, expect, it } from "vitest";
import { readHandleResponse, retryDelayMs } from "../lib/handle-check";

function res(status: number, body: unknown, headers: Record<string, string> = {}) {
  return { ok: status >= 200 && status < 300, status, headers: new Headers(headers), json: async () => body };
}

describe("the sign-up name check", () => {
  it("never reads a rate limit as taken (the audit's 'Not available' for a free name)", async () => {
    const r = await readHandleResponse(res(429, { error: "Too many requests. Wait a minute and try again." }, { "retry-after": "60" }), 1);
    expect(r).toEqual({ state: "unknown", retryInMs: 60_000 });
  });
  it("treats a server error or an unreadable answer as unknown", async () => {
    expect((await readHandleResponse(res(500, null), 1)).state).toBe("unknown");
    expect((await readHandleResponse(res(200, { error: "x" }), 1)).state).toBe("unknown");
  });
  it("reports a free name as free, and a taken or invalid one with the server's reason", async () => {
    expect(await readHandleResponse(res(200, { available: true }), 1)).toEqual({ state: "ok" });
    expect(await readHandleResponse(res(200, { available: false, reason: "Someone already has this name" }), 1)).toEqual({ state: "no", reason: "Someone already has this name" });
    expect(await readHandleResponse(res(200, { available: false }), 1)).toEqual({ state: "no", reason: "Someone already has this name" });
  });
  it("backs off 2, 4, 8 s up to 30 s, and honours Retry-After up to a minute", () => {
    expect([1, 2, 3, 4, 5, 6].map((a) => retryDelayMs(a, null))).toEqual([2000, 4000, 8000, 16000, 30000, 30000]);
    expect(retryDelayMs(1, "5")).toBe(5000);
    expect(retryDelayMs(1, "600")).toBe(60_000);
    expect(retryDelayMs(3, "soon")).toBe(8000);
  });
});
