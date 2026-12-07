import { expect, test, type Page } from "@playwright/test";
import { addTipJar, onTestnet, person, startMining } from "./helpers";
import { addRusd } from "./rusd-helpers";

const WIDTHS = [1440, 1280] as const;

/** At each desktop width: nothing scrolls sideways, and a full-page screenshot is kept to be looked at. */
async function checkWide(page: Page, name: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForLoadState("networkidle").catch(() => undefined);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} at ${width}px: no sideways scroll`).toBe(true);
    await page.screenshot({ path: `e2e-shots/desktop-rusd-${name}-${width}.png`, fullPage: true });
  }
}

/**
 * The RUSD screens at desktop width (1440 and 1280 px): the pocket's RUSD panel, a RUSD treat
 * (chosen, paid and confirmed), and a RUSD group order from both sides. Zero console errors.
 */
test("RUSD screens hold together at desktop width", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: testnet RUSD is not available yet (faucet)");
  test.skip(info.project.name !== "desktop", "desktop widths");
  test.setTimeout(1_800_000);
  const errors: string[] = [];
  const stop = startMining();
  const wide = { ...info.project.use, viewport: { width: 1440, height: 900 } };

  const creator = await person(await browser.newContext(wide), "dzc", errors);
  await addTipJar(creator.page, async (p) => { await p.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click(); });
  await expect(creator.page.getByTestId("rusd-panel")).toBeVisible({ timeout: 60_000 });
  await checkWide(creator.page, "1-pocket-panel-empty");
  await addRusd(creator.page, "10 RUSD");
  await checkWide(creator.page, "2-pocket-panel-held");

  await creator.page.goto("/home/orders/new");
  await creator.page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
  await creator.page.getByLabel("What are you ordering?").fill("Screen-printed tote bags");
  await creator.page.getByLabel("Price per person (RUSD)").fill("2");
  await creator.page.getByLabel("People needed").fill("2");
  await creator.page.getByRole("button", { name: "3 days", exact: true }).click();
  await expect(creator.page.getByTestId("order-total")).toContainText("RUSD");
  await checkWide(creator.page, "3-order-new");
  await creator.page.getByRole("button", { name: "Publish group order" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  await checkWide(creator.page, "3b-order-share");
  await creator.page.getByRole("link", { name: "Go to my order" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
  const orderId = creator.page.url().split("/").pop()!;
  await checkWide(creator.page, "4-order-detail");
  // Her pocket stays open so the treat and the hold are accepted.
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("rusd-balance")).toBeVisible({ timeout: 180_000 });

  const fan = await person(await browser.newContext(wide), "dzf", errors);
  await addRusd(fan.page, "10 RUSD");
  await fan.page.goto(`/${creator.handle}`);
  await checkWide(fan.page, "5-public-page");
  await fan.page.getByRole("link", { name: /Send .* a treat/ }).click();
  await expect(fan.page.getByRole("button", { name: "5 RUSD", exact: true })).toBeVisible();
  await fan.page.getByRole("button", { name: "5 RUSD", exact: true }).click();
  await checkWide(fan.page, "6-treat");
  await fan.page.getByRole("button", { name: "Send 5 RUSD treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
  await checkWide(fan.page, "7-treat-paid");

  await fan.page.goto(`/${creator.handle}/order/${orderId}`);
  await expect(fan.page.getByRole("button", { name: "Hold 2 RUSD and join" })).toBeVisible();
  await checkWide(fan.page, "8-order-join");
  await fan.page.getByRole("button", { name: "Hold 2 RUSD and join" }).click();
  await expect(fan.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
  await checkWide(fan.page, "9-order-held");
  await fan.page.goto("/pocket");
  await fan.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(fan.page.getByTestId("rusd-balance")).toBeVisible({ timeout: 180_000 });
  await checkWide(fan.page, "10-fan-pocket");
  await stop();
  expect(errors).toEqual([]);
});
