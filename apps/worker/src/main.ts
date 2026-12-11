/** Tsunagu's job runner (LLD §7). Run with the same environment as the web app. */
import { createOpsReporter } from "@tsunagu/notify/ops";
import { startHeartbeat } from "./heartbeat.js";
import { checkWorkerSettings } from "./settings.js";
import type { Logger } from "./schedule.js";

// Settings first: jobs.ts reads some of them as it loads, so it is imported only after the check.
checkWorkerSettings();

const { connect } = await import("@tsunagu/db");
const { createGateway } = await import("@tsunagu/gateway");
const { cchLightningPayer, cchOrderStatusReader, createPayments, IDLE_EVICT_MS, tokenCipher } = await import("@tsunagu/payments");
const { vapidSubject, webPushSender } = await import("@tsunagu/notify");
const { buildJobs } = await import("./jobs.js");
const { startJobs } = await import("./schedule.js");
const { becomeLeader } = await import("./leader.js");
type Sender = import("@tsunagu/notify").Sender;

const env = (name: string): string => process.env[name] as string; // checked above

// Error events also go to ALERT_WEBHOOK_URL and SENTRY_DSN when set (deploy/RUNBOOK.md, "Alerts").
const ops = createOpsReporter({ service: "worker" });
const log: Logger = (level, event, detail) => {
  process.stderr.write(`${JSON.stringify({ level, event, at: new Date().toISOString(), ...detail })}\n`);
  if (level === "error") void ops.report(level, event, detail);
};

const { db, pool, settings: poolLimits } = connect(env("DATABASE_URL"));
const gateway = createGateway({
  hubRpcUrl: env("HUB_RPC_URL"),
  operatorToken: env("LSP_OPERATOR_TOKEN"),
  ckbRpcUrl: env("CKB_RPC_URL"),
  devChain: process.env.DEV_CHAIN === "true",
});
const payments = createPayments({ db, gateway, tokens: tokenCipher(env("TOKEN_KEY")), log: (event, detail) => log("error", event, detail),
  // Lightning payments (PLAN 10.1): the CCH order is the payer's side of the request.
  lightningPayer: cchLightningPayer(process.env) });
// An empty or invalid setting means the default: 0 would put every awake pocket to sleep each minute.
const idleSetting = Number(process.env.TENANT_IDLE_MS || NaN);
const idleEvictMs = Number.isFinite(idleSetting) && idleSetting > 0 ? idleSetting : IDLE_EVICT_MS;
// Web Push, when this deployment has VAPID keys (see apps/web/.env.example).
const subject = vapidSubject(process.env);
const vapid = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && subject
  ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY, subject }
  : null;
if (process.env.VAPID_PUBLIC_KEY && !subject) log("error", "notify.no_subject", { reason: "set VAPID_SUBJECT to an https: URL or mailto: address" });
const push: Sender | null = vapid ? webPushSender(vapid) : null;
// The heartbeat file /api/ready and the compose healthcheck read (WORKER_HEARTBEAT_FILE).
const heartbeat = startHeartbeat(process.env.WORKER_HEARTBEAT_FILE?.trim(), (reason) => log("error", "worker.heartbeat_failed", { reason }));
// One worker at a time: a second replica waits here until the first stops (audit 05, P2-12).
const leadership = await becomeLeader(pool, {
  onWaiting: () => log("info", "worker.waiting_for_lock", {}),
  onLost: (e) => { log("error", "worker.lock_lost", { error: e.message }); process.exit(1); },
});
const jobs = startJobs(buildJobs({ db, gateway, payments, idleEvictMs, push, readCch: cchOrderStatusReader(process.env), log: (event, detail) => log("error", event, detail), onPushError: (e) => log("error", "notify.send_failed", { error: String((e as { body?: string }).body ?? e) }) }), log,
  () => heartbeat.jobSettled());
log("info", "worker.started", { idleEvictMs, pool: poolLimits, notifications: push !== null, alerts: ops.enabled, heartbeat: Boolean(process.env.WORKER_HEARTBEAT_FILE?.trim()) });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    log("info", "worker.stopping", { signal });
    heartbeat.stop();
    void jobs.stop().then(() => leadership.release()).then(() => pool.end()).then(() => process.exit(0));
  });
}
