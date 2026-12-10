import { expect, test } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, signUp } from "./helpers";

/**
 * Creator screens on a desktop (≥900 px, visual audit P1 #3): every screen of one's own, dashboards
 * and forms alike, has the same left sidebar beside its content, and nothing scrolls sideways. A
 * tablet keeps the phone card with the tab bar at the bottom.
 */
const OWN_SCREENS = ["/home", "/home/add", "/pocket", "/money", "/home/stats", "/home/invoices", "/home/invoices/new", "/home/shop-orders",
  "/home/goals/new", "/home/orders/new", "/home/settings", "/home/supporters", "/home/split", "/helper"];

test("creator screens share one sidebar shell on desktop and stay intact at every width", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  const errors: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const { page } = await signUp(context, "dk", errors);
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of OWN_SCREENS) {
      await page.goto(path);
      const nav = page.getByRole("navigation", { name: "Main" });
      await expect(nav, `${width}px ${path}: one sidebar`).toHaveCount(1);
      await expect(nav).toBeVisible();
      const box = (await nav.boundingBox())!;
      const content = (await page.locator(".creator-frame > .phone > :is(header, main)").first().boundingBox())!;
      expect(box.x, `${width}px ${path}: sidebar at the left edge`).toBe(0);
      expect(box.x + box.width, `${width}px ${path}: sidebar left of the content`).toBeLessThanOrEqual(content.x + 1);
      expect(box.height, `${width}px ${path}: sidebar runs down the side`).toBeGreaterThan(600);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px ${path}: no sideways scroll`).toBe(true);
      if (width === 1440) await page.screenshot({ path: `e2e-shots/desktop-dash${path.replaceAll("/", "-")}.png`, fullPage: true });
    }
  }
  // A tablet: the phone card with the tab bar at the bottom.
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto("/home");
  const nav = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
  expect(nav.width, "768px: tab bar spans the card").toBeGreaterThan(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "768px: no sideways scroll").toBe(true);
  await page.screenshot({ path: "e2e-shots/desktop-dash-home-768.png", fullPage: true });
  expect(errors).toEqual([]);
});

/**
 * A creator's public page on a desktop (board S_DeskPage): how paying works on the left, the page
 * in the middle, the thank-you wall on the right. Uses pages from earlier runs (one with public
 * notes, one with a live group order); below 1100 px it is the phone card again.
 */
test("a public page uses three columns on desktop", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.skip(onTestnet, "Layout only; the dev chain's pages cover it");
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  // The page with the most public notes, and a page with a live group order.
  const walled = (await db.query(`select u.handle from users u
    join payment_requests p on p.payee_user_id = u.id and p.status = 'paid'
    join messages m on m.payment_request_id = p.id and m.public
    group by u.handle order by count(*) desc limit 1`)).rows[0] as { handle: string } | undefined;
  const ordering = (await db.query(`select u.handle from users u
    join blocks b on b.user_id = u.id and b.status = 'live' and b.type = 'group_order'
    join campaigns c on c.block_id = b.id and c.status = 'open' and c.deadline_at > now()
    limit 1`)).rows[0] as { handle: string } | undefined;
  await db.end();
  test.skip(!walled || !ordering, "Needs pages from earlier runs: run the tip and group-order specs first");
  const errors: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/${walled!.handle}`);
  const aside = (await page.getByTestId("desk-aside").boundingBox())!;
  const blocks = (await page.locator(".page-blocks").boundingBox())!;
  const wall = (await page.getByTestId("wall-desk").boundingBox())!;
  expect(aside.x + aside.width).toBeLessThanOrEqual(blocks.x);
  expect(blocks.x + blocks.width).toBeLessThanOrEqual(wall.x);
  expect(await page.getByTestId("wall-desk").locator("li").count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "e2e-shots/desktop-public-page.png", fullPage: true });
  await page.goto(`/${ordering!.handle}`);
  await expect(page.getByTestId("desk-aside")).toContainText("Money that waits");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "e2e-shots/desktop-public-order.png", fullPage: true });
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/${walled!.handle}`);
    await expect(page.getByTestId("desk-aside")).toBeHidden();
    await expect(page.getByTestId("wall-latest")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  expect(errors).toEqual([]);
});
