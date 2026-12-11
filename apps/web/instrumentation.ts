import type { Instrumentation } from "next";

/** Runs once when the server starts (not during `next build`); the check itself is Node-only. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") (await import("./instrumentation-node")).checkSettings();
}

/**
 * Every server error Next.js catches (a page render, a route handler, a server action, the proxy)
 * becomes one JSON line on stderr and, when ALERT_WEBHOOK_URL or SENTRY_DSN is set, an operator
 * alert (deploy/RUNBOOK.md, "Alerts"). Node runtime only; the request's headers are never sent.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  await (await import("./instrumentation-node")).reportRequestError(error, request, context);
};
