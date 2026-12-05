/** Runs once when the server starts (not during `next build`); the check itself is Node-only. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") (await import("./instrumentation-node")).checkSettings();
}
