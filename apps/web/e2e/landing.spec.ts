import { expect, test } from "@playwright/test";

/** The landing page: readable on a phone and on desktop, no sideways scroll, and Claim leads to sign-up with the name. */
test("the landing page explains Tsunagu and hands a claimed name to sign-up", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("One link. Every way to get paid. Straight to you.");
  await expect(page.getByRole("heading", { name: "Money that waits" })).toBeVisible();
  // Every section of the board (V3Landing) is there.
  await expect(page.locator(".ld-way")).toHaveCount(5);
  await expect(page.locator(".ld-step")).toHaveCount(3);
  await expect(page.locator(".ld-split")).toHaveCount(4);
  await expect(page.locator(".ld-look")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Tie your first knot" })).toBeVisible();
  await expect(page.getByRole("contentinfo")).toContainText("Names and amounts on these pages are examples.");
  // The looks are drawn with the product's own look styles.
  for (const look of ["sticker", "mochi", "notebook"]) await expect(page.locator(`.ld-look .ld-sample.theme-${look}`)).toHaveCount(1);
  // Nothing wider than the screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-56-landing.png`, fullPage: true });
  // The name is checked as it is typed, with the sign-up's own check.
  await page.locator("#claim-top").fill("ab");
  await expect(page.locator("#claim-top-hint")).toHaveText("3 to 30 letters, numbers or _");
  const fresh = `mika${Date.now().toString(36)}`;
  await page.locator("#claim-top").fill(fresh);
  await expect(page.locator("#claim-top-hint")).toContainText(`tsunagu/${fresh} is free to claim`);
  await page.locator("#claim-top").fill("admin");
  await expect(page.locator("#claim-top-hint")).not.toContainText("free to claim");
  // What a link can't carry is turned into the name it becomes, said before Claim, and carried over.
  await page.locator("#claim-top").fill("hana shop!");
  await expect(page.locator("#claim-top-hint")).toContainText("Links use only a–z, 0–9 and _, so this becomes tsunagu/hana_shop.");
  await page.locator("#claim-top").press("Enter");
  await expect(page).toHaveURL(/\/start\?h=hana_shop&typed=hana\+shop%21$/);
  await expect(page.locator("#claim-handle")).toHaveValue("hana_shop");
  await expect(page.getByTestId("claim-changed")).toHaveText("“hana shop!” became tsunagu/hana_shop: links use only lowercase letters, numbers and _.");
  await page.screenshot({ path: `e2e-shots/${info.project.name}-56b-claim-carried.png`, fullPage: true });
  await page.goto("/");
  await page.locator("#claim-top").fill("mika_draws");
  await page.locator("#claim-top").press("Enter");
  await expect(page).toHaveURL(/\/start\?h=mika_draws$/);
  expect(errors).toEqual([]);
});

/** The board is a fixed 1440 px canvas; the page has to hold together at every common width. */
test("the landing page has no sideways scroll from a small phone to a wide desktop", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  for (const width of [360, 390, 768, 1024, 1100, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width}px`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `e2e-shots/landing-${width}.png` });
  }
  expect(errors).toEqual([]);
});
