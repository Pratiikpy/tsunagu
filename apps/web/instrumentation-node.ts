import { proxySettingWarning } from "@tsunagu/core";
import { REQUIRED_SETTINGS } from "./lib/server";

/** Refuse to start without a required setting (they are read on first use; see lib/server.ts). */
export function checkSettings(): void {
  const missing = REQUIRED_SETTINGS.filter((name) => !process.env[name]);
  // Fatal on a public origin: without it every visitor shares one rate limit, so one stranger could
  // lock everyone out of signing in (audit 06, M5; QA area E, finding 8).
  const proxyProblem = proxySettingWarning(process.env);
  if (proxyProblem) {
    process.stderr.write(`${JSON.stringify({ level: "error", event: "trust_proxy_headers_unset", message: proxyProblem })}\n`);
    process.stderr.write(`Tsunagu can't start: ${proxyProblem}\n`);
    process.exit(1);
  }
  if (missing.length === 0) return;
  process.stderr.write(`${JSON.stringify({ level: "error", event: "settings_missing", missing })}\n`);
  process.stderr.write(`Tsunagu can't start: ${missing.join(", ")} not set
`);
  // Exit rather than throw: Next.js logs a thrown error here but keeps serving, half-configured.
  process.exit(1);
}
