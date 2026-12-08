import { expect, test } from "@playwright/test";

/** The public site's subpages: each answers its question, links to the rest, and fits any width. */
const PAGES = [
  ["/how-it-works", /straight to you/i],
  ["/for", /many ways to get paid/i],
  ["/for/selling", /Sell things/i],
  ["/for/group-orders", /enough people join/i],
  ["/for/replies", /when you deliver/i],
  ["/for/tips-and-members", /support you/i],
  ["/for/settle-up", /settle up with real money/i],
  ["/fees", /when you're paid/i],
  ["/developers", /HTTP 402/i],
  ["/help", /Questions people ask/i],
] as const;

test("every subpage loads with its own title, no errors and no sideways scroll", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  for (const [path, title] of PAGES) {
    const r = await page.goto(path);
    expect(r?.status(), path).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
  expect(errors).toEqual([]);
  // An unknown use is a 404 page (its console line is the browser's own note about the status).
  expect(await page.goto("/for/nothing-here").then((r) => r?.status())).toBe(404);
});

test("the pages link to each other, from the menu on a phone and the nav on a desktop", async ({ page }, info) => {
  await page.goto("/");
  if (info.project.name === "phone") {
    await page.getByText("Menu", { exact: true }).click();
    await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Fees" }).click();
  } else {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Fees" }).click();
  }
  await expect(page).toHaveURL(/\/fees$/);
  await page.getByRole("navigation", { name: "Footer" }).getByRole("link", { name: "For developers" }).click();
  await expect(page).toHaveURL(/\/developers$/);
  await expect(page.locator("pre.site-code")).toContainText("Authorization: Payment");
});

test("the fees page states this deployment's real fee and minimum pocket", async ({ page }) => {
  await page.goto("/fees");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("1%");
  await expect(page.getByText(/at least 200 CKB/)).toBeVisible();
});
