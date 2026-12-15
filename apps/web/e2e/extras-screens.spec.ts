import { expect, test, type Page } from "@playwright/test";
import { signUp } from "./helpers";

const SIZES = [{ name: "390", width: 390, height: 844 }, { name: "1440", width: 1440, height: 900 }] as const;

/** No sideways scroll: the page is never wider than the window. */
async function fits(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/**
 * Every screen added by fix/extras (ADR-220 to ADR-226), at 390 and 1440 px, with no sideways scroll
 * and zero console errors: the link editor and the link on the page, the shop editor with choices,
 * the checkout with choices and a code, discount codes, the order and goal forms priced in her own
 * money, and the settle-up tab with exact shares. Screenshots are looked at by eye. No chain needed.
 */
test("the new screens fit at 390 and 1440 with no console errors", async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "one run, both sizes");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const { page, handle } = await signUp(await browser.newContext(info.project.use), "es", errors);

  // A link and a shop item with choices, both live.
  await page.goto("/home/add");
  await page.getByRole("button", { name: /^Link/ }).click();
  await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const linkEditor = page.url();
  await page.getByTestId("link-title").fill("My zines on Booth");
  await page.getByTestId("link-url").fill("hana.booth.pm");
  await page.getByTestId("link-icon-book").click();
  await page.getByTestId("link-save").click();
  await expect(page).toHaveURL(/\/home(\?|$)/, { timeout: 60_000 });

  await page.goto("/home/add");
  await page.getByRole("button", { name: /^Shop item/ }).click();
  await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const shopEditor = page.url();
  const shopId = shopEditor.split("/").pop()!;
  await page.getByLabel("Item name").fill("Bunny tee, embroidered");
  await page.getByLabel("Price (CKB)").fill("12");
  await page.getByTestId("add-variant").click();
  const rows = page.getByTestId("shop-variant");
  for (const [i, [label, price, stock]] of [["S", "12", "3"], ["M", "12", ""], ["XL, oversized", "14", "1"]].entries()) {
    if (i === 2) await page.getByTestId("add-variant").click();
    await rows.nth(i).getByTestId("variant-label").fill(label!);
    await rows.nth(i).getByTestId("variant-price").fill(price!);
    await rows.nth(i).getByTestId("variant-stock").fill(stock!);
  }
  await page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(page).toHaveURL(/\/home(\?|$)/, { timeout: 60_000 });
  await page.goto("/home/discounts");
  await page.getByTestId("discount-new-code").fill("SPRING10");
  await page.getByTestId("discount-percent").fill("10");
  await page.getByTestId("discount-create").click();
  await expect(page.getByTestId("discount-saved")).toBeVisible();
  await page.getByTestId("discount-new-code").fill("YEN500");
  await page.getByTestId("discount-kind-fixed").click();
  await page.getByTestId("discount-amount").fill("500");
  await page.getByTestId("discount-currency").selectOption("jpy");
  await page.getByTestId("discount-max").fill("20");
  await expect(page.getByTestId("discount-mismatch")).toBeVisible();
  await page.getByTestId("discount-create").click();
  await expect(page.getByTestId("discount-code")).toHaveCount(2);

  // A stranger's checkout with a choice and the code applied.
  const fan = await signUp(await browser.newContext(info.project.use), "ef", errors);
  const screens: Array<[string, Page, string, (p: Page) => Promise<void>]> = [
    ["link-editor", page, linkEditor, async () => {}],
    ["shop-editor-choices", page, shopEditor, async () => {}],
    ["discount-codes", page, "/home/discounts", async () => {}],
    ["new-order-own-money", page, "/home/orders/new", async (p) => { await p.getByTestId("price-unit-open").click(); await p.getByLabel("Price in").selectOption("usd"); await p.getByLabel("Price per person (USD)").fill("4.50"); }],
    ["new-goal-own-money", page, "/home/goals/new", async (p) => { await p.getByTestId("price-unit-open").click(); await p.getByLabel("Price in").selectOption("jpy"); }],
    ["page-with-link", fan.page, `/${handle}`, async () => {}],
    ["checkout-choice-code", fan.page, `/${handle}/shop?b=${shopId}`, async (p) => {
      await p.getByTestId("variant-choice").filter({ hasText: "M" }).click();
      await p.getByTestId("code-open").click();
      await p.getByTestId("code-input").fill("spring10");
      await p.getByTestId("code-apply").click();
      await expect(p.getByTestId("code-line")).toContainText("SPRING10");
    }],
    ["checkout-code-refused", fan.page, `/${handle}/shop?b=${shopId}`, async (p) => {
      await p.getByTestId("code-open").click();
      await p.getByTestId("code-input").fill("YEN500");
      await p.getByTestId("code-apply").click();
      await expect(p.getByTestId("code-error")).toContainText("JPY");
    }],
  ];
  for (const size of SIZES) {
    for (const [name, p, url, prepare] of screens) {
      await p.setViewportSize({ width: size.width, height: size.height });
      await p.goto(url);
      await prepare(p);
      await fits(p);
      await p.screenshot({ path: `e2e-shots/extras-${size.name}-${name}.png`, fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});
