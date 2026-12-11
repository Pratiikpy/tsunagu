import { expect, test } from "@playwright/test";

/**
 * The landing page leads with money that waits (ADR-180), says plainly what a fan needs and which
 * network it runs on (ADR-181), and Claim leads to sign-up with the name.
 */
test("the landing page explains Tsunagu and hands a claimed name to sign-up", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nobody's charged until the order fills.");
  await expect(page.locator(".ld-sub")).toHaveText("One link. Every way to get paid.");
  // The signature comes straight after the hero, then the comparison, then every other way.
  const order = await page.locator("main > section[id]").evaluateAll((s) => s.map((e) => e.id));
  expect(order).toEqual(["waits", "compare", "ways", "how", "trust", "questions", "looks"]);
  await expect(page.locator(".ld-step")).toHaveCount(3);
  await expect(page.locator(".ld-split")).toHaveCount(4);
  await expect(page.locator(".ld-look")).toHaveCount(3);
  for (const look of ["sticker", "mochi", "notebook"]) await expect(page.locator(`.ld-look[data-look=${look}]`)).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Tie your first knot" })).toBeVisible();
  // Held money is released, never "comes back by itself"; the hub is described as it is (audit 09).
  const text = await page.locator("main").innerText();
  for (const claim of [/by itself/i, /nothing to claim/i, /in the middle/i, /in between/i, /freeze/i]) expect(text, String(claim)).not.toMatch(claim);
  await expect(page.locator("#trust")).toContainText("can close a pocket's channel");
  await expect(page.locator(".ld-hero-lede")).toContainText("1% when you're paid");
  // Each comparison row is a fact with its source linked.
  await expect(page.locator(".ld-compare tbody tr")).toHaveCount(4);
  await expect(page.locator(".ld-sources a")).toHaveCount(2);
  // The first question a creator asks is answered with what a fan needs today.
  await page.getByText("Do my fans need crypto?").click();
  await expect(page.getByText(/at least 200 CKB/)).toBeVisible();
  // The network line sits under both sign-up forms and in the footer.
  await expect(page.getByTestId("site-status")).toHaveCount(3);
  await expect(page.getByTestId("site-status").first()).toContainText("test CKB, not real money");
  await expect(page.getByRole("contentinfo")).toContainText("Names and amounts on these pages are examples.");
  // Nothing wider than the screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-56-landing.png`, fullPage: true });
  // The name is checked as it is typed, with the sign-up's own check.
  await page.locator("#claim-top").fill("ab");
  await expect(page.locator("#claim-top-hint")).toHaveText("3 to 30 letters, numbers or _");
  const fresh = `mika${Date.now().toString(36)}`;
  await page.locator("#claim-top").fill(fresh);
  await expect(page.locator("#claim-top-hint")).toContainText(`tsunagu/${fresh} is free to claim. To get paid, you'll open a pocket with 200 CKB of your own.`);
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
