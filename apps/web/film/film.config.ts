import { defineConfig } from "@playwright/test";

/**
 * Records the product film's footage against a running dev-chain app (default the :3400 copy):
 * `npx playwright test -c film/film.config.ts`. Not part of the test suites.
 */
export default defineConfig({
  testDir: ".",
  testMatch: /record\.spec\.ts$/,
  timeout: 3_600_000,
  workers: 1,
  reporter: "line",
  use: { baseURL: process.env.FILM_BASE_URL ?? "http://localhost:3400", actionTimeout: 120_000 },
});
