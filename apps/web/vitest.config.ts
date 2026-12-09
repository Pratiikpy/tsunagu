import { defineConfig } from "vitest/config";

/** Unit tests for the web app's own pure modules (the end-to-end suite is Playwright, in e2e/). */
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], environment: "node" },
});
