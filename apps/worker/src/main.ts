/** Tsunagu's job runner (LLD §7). Run with the same environment as the web app. */
import { connect } from "@tsunagu/db";
import { createGateway } from "@tsunagu/gateway";
import { cchLightningPayer, createPayments, IDLE_EVICT_MS, tokenCipher } from "@tsunagu/payments";
import { vapidSubject, webPushSender, type Sender } from "@tsunagu/notify";
import { buildJobs } from "./jobs.js";
import { becomeLeader } from "./leader.js";
import { startJobs, type Logger } from "./schedule.js";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

const log: Logger = (level, event, detail) =>
  process.stderr.write(`${JSON.stringify({ level, event, at: new Date().toISOString(), ...detail })}\n`);

const { db, pool } = connect(required("DATABASE_URL"));
const gateway = createGateway({
  hubRpcUrl: required("HUB_RPC_URL"),
  operatorToken: required("LSP_OPERATOR_TOKEN"),
  ckbRpcUrl: required("CKB_RPC_URL"),
  devChain: process.env.DEV_CHAIN === "true",
});
const payments = createPayments({ db, gateway, tokens: tokenCipher(required("TOKEN_KEY")), log: (event, detail) => log("error", event, detail),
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
// One worker at a time: a second replica waits here until the first stops (audit 05, P2-12).
const leadership = await becomeLeader(pool, {
  onWaiting: () => log("info", "worker.waiting_for_lock", {}),
  onLost: (e) => { log("error", "worker.lock_lost", { error: e.message }); process.exit(1); },
});
const jobs = startJobs(buildJobs({ db, gateway, payments, idleEvictMs, push, onPushError: (e) => log("error", "notify.send_failed", { error: String((e as { body?: string }).body ?? e) }) }), log);
log("info", "worker.started", { idleEvictMs, notifications: push !== null });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    log("info", "worker.stopping", { signal });
    void jobs.stop().then(() => leadership.release()).then(() => pool.end()).then(() => process.exit(0));
  });
}
