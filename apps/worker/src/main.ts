/** Tsunagu's job runner (LLD §7). Run with the same environment as the web app. */
import { connect } from "@tsunagu/db";
import { createGateway } from "@tsunagu/gateway";
import { createPayments, IDLE_EVICT_MS, tokenCipher } from "@tsunagu/payments";
import { buildJobs } from "./jobs.js";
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
const payments = createPayments({ db, gateway, tokens: tokenCipher(required("TOKEN_KEY")), log: (event, detail) => log("error", event, detail) });
const idleEvictMs = Number(process.env.TENANT_IDLE_MS ?? IDLE_EVICT_MS);
const jobs = startJobs(buildJobs({ db, gateway, payments, idleEvictMs }), log);
log("info", "worker.started", { idleEvictMs });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    log("info", "worker.stopping", { signal });
    void jobs.stop().then(() => pool.end()).then(() => process.exit(0));
  });
}
