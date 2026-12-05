import { expect, test } from "@playwright/test";

/** The landing page: readable on a phone and on desktop, no sideways scroll, and Claim leads to sign-up with the name. */
test("the landing page explains Tsunagu and hands a claimed name to sign-up", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("One link. Every way to get paid. Straight to you.");
  await expect(page.getByRole("heading", { name: "Money that waits" })).toBeVisible();
  // Nothing wider than the screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-56-landing.png`, fullPage: true });
  await page.locator("#claim-top").fill("mika_draws");
  await page.locator("#claim-top").press("Enter");
  await expect(page).toHaveURL(/\/start\?h=mika_draws$/);
  expect(errors).toEqual([]);
});
