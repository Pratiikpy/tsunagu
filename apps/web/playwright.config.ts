import { defineConfig, devices } from "@playwright/test";

/** TSUNAGU_BASE_URL runs the suite against a server already running elsewhere (the testnet app). */
const external = process.env.TSUNAGU_BASE_URL;
const SUITE = { "x-tsunagu-suite": "1" };

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 60_000,
  fullyParallel: false,
  // The suite shares one dev chain and one server: run files one at a time.
  workers: 1,
  reporter: [["list"]],
  // A click or fill that cannot happen within a minute (a disabled button, a missing field) fails
  // then, instead of waiting out the whole test.
  use: { baseURL: external ?? "http://localhost:3000", trace: "retain-on-failure", screenshot: "only-on-failure", actionTimeout: 60_000 },
  // Every request says it comes from the suite (SUITE_HEADER in @tsunagu/core), so the accounts it
  // makes are marked as test accounts and left out of the operator's numbers (PLAN 10.3). It sits on
  // each project because specs open their own contexts from `info.project.use`.
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"], extraHTTPHeaders: SUITE } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], extraHTTPHeaders: SUITE } },
  ],
  // Server output goes to the run log, so a 500 during a run can be traced to its route.
  webServer: external ? undefined : { command: "npx next start -p 3000", url: "http://localhost:3000/start", reuseExistingServer: false, timeout: 120_000, stdout: "pipe", stderr: "pipe" },
});
