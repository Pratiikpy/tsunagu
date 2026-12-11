/**
 * Operator alerts and error tracking for the web app and the worker (deploy/RUNBOOK.md, "Alerts").
 *
 * Every event is already a JSON line on stderr. This adds two optional destinations, both off
 * unless their setting is present:
 *
 * - ALERT_WEBHOOK_URL: error events are POSTed as JSON. The body carries `text` (read by Slack's
 *   incoming webhooks) and `content` (read by Discord's) with a one-line summary, plus the event,
 *   level, service and detail for anything else. The same event is sent at most once per
 *   ALERT_COOLDOWN_MS (default 15 minutes) per process, so a hub outage is one message, not one a
 *   minute.
 * - SENTRY_DSN: error events become Sentry events, sent to the DSN's envelope endpoint with the
 *   DSN in the envelope header (no SDK; Sentry's documented envelope protocol).
 *
 * Neither ever throws, blocks the caller for long, or sends a value whose key looks secret.
 */

export type OpsLevel = "info" | "warn" | "error";

export interface OpsEnv {
  readonly ALERT_WEBHOOK_URL?: string | undefined;
  readonly ALERT_COOLDOWN_MS?: string | undefined;
  readonly SENTRY_DSN?: string | undefined;
  readonly SENTRY_ENVIRONMENT?: string | undefined;
  readonly RP_ORIGIN?: string | undefined;
}

export interface OpsReporter {
  /**
   * Send an event to the configured destinations. Only `error` events leave the process, and one
   * `dedupeKey` (the event name by default) at most once per cooldown.
   */
  report(level: OpsLevel, event: string, detail: Record<string, unknown>, dedupeKey?: string): Promise<void>;
  /** Whether any destination is configured. */
  readonly enabled: boolean;
}

export interface SentryTarget {
  readonly envelopeUrl: string;
  readonly dsn: string;
  readonly publicKey: string;
}

const DEFAULT_COOLDOWN_MS = 15 * 60_000;
const SEND_TIMEOUT_MS = 5_000;
const MAX_TEXT = 1_500;
const SECRET_KEY = /token|secret|password|private|key|authorization|cookie|dsn/i;

/** `{PROTOCOL}://{PUBLIC_KEY}[:{SECRET}]@{HOST}{PATH}/{PROJECT_ID}` → its envelope endpoint, or null. */
export function parseSentryDsn(dsn: string | undefined): SentryTarget | null {
  const raw = dsn?.trim();
  if (!raw) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!url.username) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const project = parts.pop();
  if (!project || !/^\d+$/.test(project)) return null;
  const prefix = parts.length ? `/${parts.join("/")}` : "";
  return { envelopeUrl: `${url.protocol}//${url.host}${prefix}/api/${project}/envelope/`, dsn: raw, publicKey: decodeURIComponent(url.username) };
}

/** A copy of `detail` with secret-looking keys masked and long strings cut, safe to send off-box. */
export function scrubDetail(detail: Record<string, unknown>, depth = 0): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(detail)) {
    if (SECRET_KEY.test(k)) { out[k] = "[redacted]"; continue; }
    if (typeof v === "string") out[k] = v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}…` : v;
    else if (typeof v === "bigint") out[k] = v.toString();
    else if (v && typeof v === "object" && !Array.isArray(v) && depth < 3) out[k] = scrubDetail(v as Record<string, unknown>, depth + 1);
    else out[k] = v;
  }
  return out;
}

/** The one-line summary a person reads in a chat channel. */
export function alertSummary(service: string, event: string, detail: Record<string, unknown>): string {
  const reason = ["error", "reason", "message"].map((k) => detail[k]).find((v): v is string => typeof v === "string" && v.length > 0);
  const text = `[Tsunagu ${service}] ${event}${reason ? `: ${reason}` : ""}`;
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

/** Sentry's envelope: header line, item header line, event payload line. */
export function sentryEnvelope(target: SentryTarget, service: string, event: string, detail: Record<string, unknown>, now: Date, eventId: string, environment: string | undefined): string {
  const message = alertSummary(service, event, detail);
  const payload = {
    event_id: eventId,
    timestamp: now.getTime() / 1000,
    platform: "node",
    level: "error",
    logger: service,
    ...(environment ? { environment } : {}),
    message: { formatted: message },
    tags: { service, event },
    extra: detail,
  };
  return [
    JSON.stringify({ event_id: eventId, dsn: target.dsn, sent_at: now.toISOString() }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(payload),
  ].join("\n") + "\n";
}

function cooldownMs(env: OpsEnv): number {
  const n = Number(env.ALERT_COOLDOWN_MS);
  return Number.isFinite(n) && n >= 0 && env.ALERT_COOLDOWN_MS !== undefined && env.ALERT_COOLDOWN_MS !== "" ? n : DEFAULT_COOLDOWN_MS;
}

function webhookUrl(env: OpsEnv): string | null {
  const raw = env.ALERT_WEBHOOK_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? raw : null;
  } catch { return null; }
}

function randomEventId(): string {
  return globalThis.crypto.randomUUID().replace(/-/g, "");
}

export interface ReporterOptions {
  readonly service: string;
  readonly env?: OpsEnv;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
  /** Where a failed delivery is noted (stderr by default); never re-reported. */
  readonly onDeliveryError?: (destination: "webhook" | "sentry", reason: string) => void;
}

export function createOpsReporter(options: ReporterOptions): OpsReporter {
  const env = options.env ?? (process.env as OpsEnv);
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const webhook = webhookUrl(env);
  const sentry = parseSentryDsn(env.SENTRY_DSN);
  const cooldown = cooldownMs(env);
  const environment = env.SENTRY_ENVIRONMENT?.trim() || undefined;
  const lastSent = new Map<string, number>();
  const noteFailure = options.onDeliveryError
    ?? ((destination, reason) => process.stderr.write(`${JSON.stringify({ level: "warn", event: "ops.delivery_failed", at: new Date().toISOString(), destination, reason })}\n`));

  async function post(destination: "webhook" | "sentry", url: string, body: string, headers: Record<string, string>): Promise<void> {
    try {
      const res = await fetchImpl(url, { method: "POST", headers, body, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
      if (!res.ok) noteFailure(destination, `HTTP ${res.status}`);
    } catch (e) {
      noteFailure(destination, e instanceof Error ? e.message : String(e));
    }
  }

  return {
    enabled: Boolean(webhook || sentry),
    async report(level, event, detail, dedupeKey) {
      if (level !== "error" || (!webhook && !sentry)) return;
      const t = now();
      const key = dedupeKey ?? event;
      const last = lastSent.get(key);
      if (last !== undefined && t - last < cooldown) return;
      lastSent.set(key, t);
      if (lastSent.size > 1_000) for (const [k, v] of lastSent) if (t - v >= cooldown) lastSent.delete(k);
      const safe = scrubDetail(detail);
      const sends: Promise<void>[] = [];
      if (webhook) {
        const text = alertSummary(options.service, event, safe);
        sends.push(post("webhook", webhook, JSON.stringify({ text, content: text, event, level, service: options.service, at: new Date(t).toISOString(), detail: safe }), { "content-type": "application/json" }));
      }
      if (sentry) {
        sends.push(post("sentry", sentry.envelopeUrl, sentryEnvelope(sentry, options.service, event, safe, new Date(t), randomEventId(), environment), {
          "content-type": "application/x-sentry-envelope",
          "x-sentry-auth": `Sentry sentry_version=7, sentry_client=tsunagu-ops/1.0, sentry_key=${sentry.publicKey}`,
        }));
      }
      await Promise.all(sends);
    },
  };
}

/** The worker's heartbeat file (WORKER_HEARTBEAT_FILE), written each tick and read by /api/ready. */
export interface Heartbeat {
  /** When the file was last written (the worker's process is alive). */
  readonly at: string;
  /** When any job last finished, successfully or not (the scheduler is not stuck). */
  readonly lastJobAt: string | null;
  readonly pid: number;
}

/** A worker is live when its file was written recently and a job finished recently. */
export const HEARTBEAT_MAX_AGE_MS = 2 * 60_000;
export const JOB_MAX_AGE_MS = 5 * 60_000;

export type HeartbeatVerdict = { readonly ok: true; readonly ageMs: number } | { readonly ok: false; readonly reason: string };

export function judgeHeartbeat(raw: string | null, nowMs: number): HeartbeatVerdict {
  if (raw === null) return { ok: false, reason: "no heartbeat file" };
  let hb: Partial<Heartbeat>;
  try { hb = JSON.parse(raw) as Partial<Heartbeat>; } catch { return { ok: false, reason: "heartbeat file is not JSON" }; }
  const at = typeof hb.at === "string" ? Date.parse(hb.at) : NaN;
  if (!Number.isFinite(at)) return { ok: false, reason: "heartbeat has no time" };
  const age = nowMs - at;
  if (age > HEARTBEAT_MAX_AGE_MS) return { ok: false, reason: `last heartbeat ${Math.round(age / 1000)} s ago` };
  const job = typeof hb.lastJobAt === "string" ? Date.parse(hb.lastJobAt) : NaN;
  if (!Number.isFinite(job)) return { ok: false, reason: "no job has finished yet" };
  if (nowMs - job > JOB_MAX_AGE_MS) return { ok: false, reason: `no job finished for ${Math.round((nowMs - job) / 1000)} s` };
  return { ok: true, ageMs: Math.max(0, age) };
}
