import type { Instrumentation } from "next";
import { proxySettingWarning } from "@tsunagu/core";
import { createOpsReporter } from "@tsunagu/notify/ops";
import { REQUIRED_SETTINGS } from "./lib/server";

const ops = createOpsReporter({ service: "web" });

type RequestErrorArgs = Parameters<Instrumentation.onRequestError>;

/** One structured line per server error, and an alert when a destination is configured. */
export async function reportRequestError(error: RequestErrorArgs[0], request: RequestErrorArgs[1], context: RequestErrorArgs[2]): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : undefined;
  // The path without its query string: a query can carry a reference someone shared privately.
  const detail = {
    message, digest, method: request.method, path: request.path.split("?")[0],
    route: context.routePath, routeType: context.routeType, renderSource: context.renderSource,
    stack: error instanceof Error ? error.stack?.split("\n").slice(0, 8).join("\n") : undefined,
  };
  process.stderr.write(`${JSON.stringify({ level: "error", event: "request_error", at: new Date().toISOString(), ...detail })}\n`);
  // One alert per route and message per cooldown, so distinct failures are not hidden behind one.
  await ops.report("error", "request_error", detail, `request_error|${context.routePath}|${message.slice(0, 120)}`);
}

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
