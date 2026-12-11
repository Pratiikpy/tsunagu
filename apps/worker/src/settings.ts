/**
 * The worker's settings, checked before anything else loads (deploy/README.md lists each one).
 * A missing or malformed value stops the worker with one clear line naming it, instead of a stack
 * trace from deep inside a job the first time the value is read.
 */

/** Without these the worker cannot do any of its jobs. */
export const REQUIRED_WORKER_SETTINGS = ["DATABASE_URL", "HUB_RPC_URL", "LSP_OPERATOR_TOKEN", "CKB_RPC_URL", "TOKEN_KEY"] as const;

/** Optional, but when set they must be whole numbers (jobs.ts parses them with BigInt or Number). */
const WHOLE_NUMBER_SETTINGS = [
  "HUB_MIN_FUNDS_CKB", "HUB_MIN_COINS", "HUB_MIN_TOKEN_POCKETS", "HUB_POCKET_CONTRIBUTION_CKB",
  "HUB_AUTO_ACCEPT_SHANNONS", "HUB_POCKET_TOKEN_CONTRIBUTION", "HUB_POCKET_WBTC_CONTRIBUTION", "TENANT_IDLE_MS",
  "PLATFORM_FEE_BP", "DB_POOL_MAX", "DB_STATEMENT_TIMEOUT_MS", "DB_IDLE_IN_TRANSACTION_MS", "DB_CONNECT_TIMEOUT_MS",
] as const;

/** Optional, but when set they must be a JSON script as Fiber writes it ({ code_hash, hash_type, args }): jobs.ts and the web app read that shape. */
const SCRIPT_SETTINGS = ["RUSD_TYPE_SCRIPT", "WBTC_TYPE_SCRIPT"] as const;

export interface SettingsProblem {
  readonly name: string;
  readonly problem: string;
}

export function workerSettingsProblems(env: NodeJS.ProcessEnv): SettingsProblem[] {
  const problems: SettingsProblem[] = [];
  for (const name of REQUIRED_WORKER_SETTINGS) {
    if (!env[name]?.trim()) problems.push({ name, problem: "not set" });
  }
  for (const name of WHOLE_NUMBER_SETTINGS) {
    const raw = env[name]?.trim();
    if (raw && !/^\d+$/.test(raw)) problems.push({ name, problem: "must be a whole number" });
  }
  for (const name of SCRIPT_SETTINGS) {
    const raw = env[name]?.trim();
    if (!raw) continue;
    try {
      const s = JSON.parse(raw) as Record<string, unknown>;
      if (typeof s.code_hash !== "string" || typeof s.hash_type !== "string" || typeof s.args !== "string") throw new Error("shape");
    } catch {
      problems.push({ name, problem: "must be JSON like {\"code_hash\":\"0x…\",\"hash_type\":\"type\",\"args\":\"0x…\"}" });
    }
  }
  const heartbeat = env.WORKER_HEARTBEAT_FILE?.trim();
  if (heartbeat && !heartbeat.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(heartbeat)) problems.push({ name: "WORKER_HEARTBEAT_FILE", problem: "must be an absolute path" });
  return problems;
}

/** Stop the process with a readable message when a setting is wrong. */
export function checkWorkerSettings(env: NodeJS.ProcessEnv = process.env): void {
  const problems = workerSettingsProblems(env);
  if (problems.length === 0) return;
  process.stderr.write(`${JSON.stringify({ level: "error", event: "settings_invalid", at: new Date().toISOString(), service: "worker", problems })}\n`);
  process.stderr.write(`The Tsunagu worker can't start: ${problems.map((p) => `${p.name} ${p.problem}`).join("; ")}\n`);
  process.exit(1);
}
