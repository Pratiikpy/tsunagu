import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

/**
 * Creator screens on a desktop (≥1100 px): the tab bar becomes a left sidebar, the content sits
 * beside it in two columns, and nothing scrolls sideways. Narrower windows keep the phone card.
 */
test("creator screens use a sidebar dashboard on desktop and stay intact at every width", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  const errors: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const { page } = await signUp(context, "dk", errors);
  for (const path of ["/home", "/money", "/home/stats", "/home/invoices", "/home/shop-orders"]) {
    await page.goto(path);
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav).toBeVisible();
    const box = (await nav.boundingBox())!;
    const main = (await page.locator(".phone.wide > :not(.creator-nav)").first().boundingBox())!;
    expect(box.x + box.width, `${path}: sidebar left of the content`).toBeLessThanOrEqual(main.x + 1);
    expect(box.height, `${path}: sidebar runs down the side`).toBeGreaterThan(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${path}: no sideways scroll`).toBe(true);
    await page.screenshot({ path: `e2e-shots/desktop-dash${path.replaceAll("/", "-")}.png`, fullPage: true });
  }
  // A laptop just under the breakpoint, and a tablet: the phone card with the tab bar at the bottom.
  for (const width of [1024, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/home");
    const nav = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
    expect(nav.width, `${width}px: tab bar spans the card`).toBeGreaterThan(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px: no sideways scroll`).toBe(true);
    await page.screenshot({ path: `e2e-shots/desktop-dash-home-${width}.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});
