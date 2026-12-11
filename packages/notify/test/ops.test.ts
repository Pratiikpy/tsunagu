import { describe, expect, test } from "vitest";
import { alertSummary, createOpsReporter, judgeHeartbeat, parseSentryDsn, scrubDetail, sentryEnvelope } from "../src/ops.js";

type Call = { url: string; body: string; headers: Record<string, string> };

function recorder(status = 200) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: String(init?.body), headers: init?.headers as Record<string, string> });
    return new Response("{}", { status });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe("Sentry DSN", () => {
  test("a DSN becomes its envelope endpoint and public key", () => {
    expect(parseSentryDsn("https://abc123@o42.ingest.sentry.io/4506")).toEqual({
      envelopeUrl: "https://o42.ingest.sentry.io/api/4506/envelope/", dsn: "https://abc123@o42.ingest.sentry.io/4506", publicKey: "abc123",
    });
    expect(parseSentryDsn("https://key:secret@sentry.example.com/base/7")?.envelopeUrl).toBe("https://sentry.example.com/base/api/7/envelope/");
  });
  test("empty, malformed or keyless DSNs are off", () => {
    for (const d of [undefined, "", "  ", "not a url", "https://sentry.io/1", "https://k@sentry.io/notanumber", "ftp://k@host/1"]) {
      expect(parseSentryDsn(d)).toBeNull();
    }
  });
  test("the envelope is three JSON lines: header with the DSN, item header, event", () => {
    const target = parseSentryDsn("https://k@s.example/9")!;
    const lines = sentryEnvelope(target, "worker", "hub.health", { error: "tip old" }, new Date("2026-12-11T00:00:00Z"), "a".repeat(32), "testnet").trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[0]!)).toMatchObject({ event_id: "a".repeat(32), dsn: "https://k@s.example/9", sent_at: "2026-12-11T00:00:00.000Z" });
    expect(JSON.parse(lines[1]!)).toEqual({ type: "event" });
    expect(JSON.parse(lines[2]!)).toMatchObject({ level: "error", environment: "testnet", tags: { service: "worker", event: "hub.health" }, message: { formatted: "[Tsunagu worker] hub.health: tip old" } });
  });
});

describe("scrubbing", () => {
  test("secret-looking keys are masked, at depth too; long text is cut", () => {
    const out = scrubDetail({ error: "x".repeat(2000), operatorToken: "t", nested: { password: "p", ok: 1 }, n: 5n });
    expect(out.operatorToken).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).password).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).ok).toBe(1);
    expect((out.error as string).length).toBeLessThan(1600);
    expect(out.n).toBe("5");
  });
  test("the summary names the service, event and reason", () => {
    expect(alertSummary("web", "request_error", { message: "boom" })).toBe("[Tsunagu web] request_error: boom");
    expect(alertSummary("worker", "hub.funds", {})).toBe("[Tsunagu worker] hub.funds");
  });
});

describe("reporter", () => {
  test("off by default: nothing is sent", async () => {
    const { calls, fetchImpl } = recorder();
    const r = createOpsReporter({ service: "worker", env: {}, fetchImpl });
    expect(r.enabled).toBe(false);
    await r.report("error", "hub.health", { error: "x" });
    expect(calls).toHaveLength(0);
  });
  test("only errors leave the process", async () => {
    const { calls, fetchImpl } = recorder();
    const r = createOpsReporter({ service: "worker", env: { ALERT_WEBHOOK_URL: "https://hooks.example/a" }, fetchImpl });
    await r.report("info", "worker.started", {});
    await r.report("warn", "x", {});
    expect(calls).toHaveLength(0);
  });
  test("the webhook gets text and content for chat tools, and the detail scrubbed", async () => {
    const { calls, fetchImpl } = recorder();
    const r = createOpsReporter({ service: "worker", env: { ALERT_WEBHOOK_URL: "https://hooks.example/a" }, fetchImpl, now: () => 1_000 });
    await r.report("error", "hub.funds", { reason: "low", token: "secret" });
    expect(calls).toHaveLength(1);
    const body = JSON.parse(calls[0]!.body);
    expect(body).toMatchObject({ text: "[Tsunagu worker] hub.funds: low", content: "[Tsunagu worker] hub.funds: low", event: "hub.funds", level: "error", service: "worker" });
    expect(body.detail.token).toBe("[redacted]");
  });
  test("the same event is sent once per cooldown; another event is not held back", async () => {
    const { calls, fetchImpl } = recorder();
    let t = 0;
    const r = createOpsReporter({ service: "worker", env: { ALERT_WEBHOOK_URL: "https://hooks.example/a", ALERT_COOLDOWN_MS: "60000" }, fetchImpl, now: () => t });
    await r.report("error", "hub.health", {});
    t = 30_000; await r.report("error", "hub.health", {});
    await r.report("error", "hub.funds", {});
    t = 61_000; await r.report("error", "hub.health", {});
    expect(calls.map((c) => JSON.parse(c.body).event)).toEqual(["hub.health", "hub.funds", "hub.health"]);
  });
  test("Sentry gets an envelope with the auth header", async () => {
    const { calls, fetchImpl } = recorder();
    const r = createOpsReporter({ service: "web", env: { SENTRY_DSN: "https://pub@s.example/3" }, fetchImpl });
    await r.report("error", "request_error", { message: "boom" });
    expect(calls[0]!.url).toBe("https://s.example/api/3/envelope/");
    expect(calls[0]!.headers["x-sentry-auth"]).toContain("sentry_key=pub");
    expect(calls[0]!.headers["content-type"]).toBe("application/x-sentry-envelope");
  });
  test("a failing destination never throws; the failure is noted", async () => {
    const failures: string[] = [];
    const fetchImpl = (async () => { throw new Error("offline"); }) as typeof fetch;
    const r = createOpsReporter({ service: "worker", env: { ALERT_WEBHOOK_URL: "https://hooks.example/a" }, fetchImpl, onDeliveryError: (d, reason) => failures.push(`${d}:${reason}`) });
    await expect(r.report("error", "x", {})).resolves.toBeUndefined();
    expect(failures).toEqual(["webhook:offline"]);
    const { fetchImpl: bad } = recorder(500);
    const r2 = createOpsReporter({ service: "worker", env: { ALERT_WEBHOOK_URL: "https://hooks.example/a" }, fetchImpl: bad, onDeliveryError: (d, reason) => failures.push(`${d}:${reason}`) });
    await r2.report("error", "y", {});
    expect(failures).toContain("webhook:HTTP 500");
  });
  test("a webhook setting that is not an http(s) URL is ignored", () => {
    expect(createOpsReporter({ service: "w", env: { ALERT_WEBHOOK_URL: "file:///etc/passwd" } }).enabled).toBe(false);
    expect(createOpsReporter({ service: "w", env: { ALERT_WEBHOOK_URL: "nonsense" } }).enabled).toBe(false);
  });
});

describe("heartbeat", () => {
  const now = Date.parse("2026-12-11T00:10:00Z");
  test("fresh file with a recent job is live", () => {
    expect(judgeHeartbeat(JSON.stringify({ at: "2026-12-11T00:09:30Z", lastJobAt: "2026-12-11T00:09:00Z", pid: 1 }), now)).toEqual({ ok: true, ageMs: 30_000 });
  });
  test("missing, garbled, old, or job-less heartbeats are not live, each with a reason", () => {
    expect(judgeHeartbeat(null, now)).toEqual({ ok: false, reason: "no heartbeat file" });
    expect(judgeHeartbeat("{", now).ok).toBe(false);
    expect(judgeHeartbeat(JSON.stringify({ at: "2026-12-11T00:05:00Z", lastJobAt: "2026-12-11T00:05:00Z" }), now)).toMatchObject({ ok: false, reason: "last heartbeat 300 s ago" });
    expect(judgeHeartbeat(JSON.stringify({ at: "2026-12-11T00:09:59Z", lastJobAt: null }), now)).toMatchObject({ ok: false, reason: "no job has finished yet" });
    expect(judgeHeartbeat(JSON.stringify({ at: "2026-12-11T00:09:59Z", lastJobAt: "2026-12-11T00:00:00Z" }), now)).toMatchObject({ ok: false, reason: "no job finished for 600 s" });
  });
});
