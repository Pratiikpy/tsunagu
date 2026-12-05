import { defineConfig, devices } from "@playwright/test";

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
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure", screenshot: "only-on-failure", actionTimeout: 60_000 },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  // Server output goes to the run log, so a 500 during a run can be traced to its route.
  webServer: { command: "npx next start -p 3000", url: "http://localhost:3000/start", reuseExistingServer: false, timeout: 120_000, stdout: "pipe", stderr: "pipe" },
});
