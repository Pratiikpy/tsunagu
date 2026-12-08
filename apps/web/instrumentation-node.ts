import { proxySettingWarning } from "@tsunagu/core";
import { REQUIRED_SETTINGS } from "./lib/server";

/** Refuse to start without a required setting (they are read on first use; see lib/server.ts). */
export function checkSettings(): void {
  const missing = REQUIRED_SETTINGS.filter((name) => !process.env[name]);
  // Not fatal, but loud: behind a proxy without it, every app shares one quote limit (QA area E, finding 8).
  const proxyWarning = proxySettingWarning(process.env);
  if (proxyWarning) process.stderr.write(`${JSON.stringify({ level: "warn", event: "trust_proxy_headers_unset", message: proxyWarning })}\n`);
  if (missing.length === 0) return;
  process.stderr.write(`${JSON.stringify({ level: "error", event: "settings_missing", missing })}\n`);
  process.stderr.write(`Tsunagu can't start: ${missing.join(", ")} not set
`);
  // Exit rather than throw: Next.js logs a thrown error here but keeps serving, half-configured.
  process.exit(1);
}
