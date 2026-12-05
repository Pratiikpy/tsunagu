import { spawn } from "node:child_process";
import { resolve } from "node:path";

/**
 * Run the real worker beside the app during the suite, as in production: it reconciles payments
 * and orders and puts idle pockets to sleep. Idle here means one minute, so the many pockets a
 * suite creates never fill the hub's active-tenant limit.
 */
export default function globalSetup() {
  // Against an external server (TSUNAGU_BASE_URL), that server runs its own worker.
  if (process.env.TSUNAGU_BASE_URL) return () => undefined;
  const worker = spawn(process.execPath, [resolve(process.cwd(), "../worker/dist/main.js")], {
    env: { ...process.env, TENANT_IDLE_MS: "60000" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  worker.stderr?.on("data", (d: Buffer) => {
    for (const line of d.toString().split("\n")) if (/"level":"error"/.test(line)) process.stderr.write(`[worker] ${line}\n`);
  });
  return () => { worker.kill(); };
}
