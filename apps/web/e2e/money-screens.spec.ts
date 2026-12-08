import { expect, test, type Page } from "@playwright/test";
import { addTipJar, hubChannel, person, startMining } from "./helpers";

async function startOrder(page: Page, title: string, price: string, target: number): Promise<string> {
  await page.goto("/home/orders/new");
  await page.getByLabel("What are you ordering?").fill(title);
  await page.getByLabel("Price per person (CKB)").fill(price);
  await page.getByLabel("People needed").fill(String(target));
  await page.getByRole("button", { name: "3 days", exact: true }).click();
  await page.getByRole("button", { name: "Publish group order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  await page.getByRole("link", { name: "Go to my order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop() as string;
}

/**
 * The money screens (boards V3Money and S_DeskMoney) from real payments: a treat that landed and
 * a group-order place that is held. The earned figure is the hub's own change to the creator's
 * channel; held money is shown apart from earned; nothing scrolls sideways at any width.
 */
test("money shows what was earned by kind, what is held, the orders and the latest payments", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "m", errors);
  await addTipJar(creator.page);
  const orderId = await startOrder(creator.page, "Washi tape set, batch 4", "3", 5);
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
  const channel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const before = BigInt((await hubChannel(channel))!.remote_balance);

  const fan = await person(await browser.newContext(info.project.use), "n", errors);
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "5 CKB", exact: true }).click();
  await fan.page.getByLabel("Say something nice (optional)").fill("for the new washi");
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
  await fan.page.goto(`/${creator.handle}/order/${orderId}`);
  await fan.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
  await expect(fan.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
  // The treat is what reached the creator's channel; the held place hasn't.
  await expect.poll(async () => BigInt((await hubChannel(channel))!.remote_balance) - before, { timeout: 120_000 }).toBe(495_000_000n);
  await stop();

  // Phone (V3Money): the split bar, the order card and the latest list.
  const page = creator.page;
  await page.goto("/money");
  await expect(page.getByTestId("money-split-ckb")).toContainText("4.95 CKB");
  await expect(page.getByTestId("money-split-ckb")).toContainText("Treats 4.95 CKB");
  await expect(page.getByTestId("money-order")).toContainText("Washi tape set, batch 4");
  await expect(page.getByTestId("money-order")).toContainText("3 CKB held");
  await expect(page.locator(".m-latest")).toContainText("sent a treat: “for the new washi”");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-money-phone.png`, fullPage: true });
  // The tools stay one tap away.
  await expect(page.getByTestId("money-invoices")).toBeVisible();
  await expect(page.getByTestId("money-stats")).toBeVisible();
  await expect(page.getByTestId("money-export")).toBeVisible();

  // Desktop (S_DeskMoney): the monthly chart, the donut, the figures and the orders table.
  for (const width of [1440, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/money");
    await expect(page.getByRole("img", { name: /^Earned in CKB by month/ })).toBeVisible();
    await expect(page.getByRole("img", { name: /by kind: Treats 100 percent/ })).toBeVisible();
    await expect(page.locator(".m-figures")).toContainText("Paid to you4.95 CKB");
    // Held money: what reaches her (the pocket's own figure) with what the fan put in beside it (QA area F, finding 3).
    await expect(page.getByTestId("money-held")).toContainText("Held for you");
    await expect(page.getByTestId("money-held")).toContainText("Fans put in 3 CKB");
    await expect(page.getByTestId("money-held").locator("dd")).toHaveText("2.97 CKB");
    await expect(page.getByTestId("money-order-row")).toContainText("Washi tape set, batch 4");
    await expect(page.getByTestId("money-order-row")).toContainText("1 of 5");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px: no sideways scroll`).toBe(true);
    await page.screenshot({ path: `e2e-shots/desktop-money-${width}.png`, fullPage: true });
  }
  // An earlier month has nothing in it, and says so; a made-up month falls back to this one.
  await page.getByTestId("money-month").selectOption({ index: 1 });
  await expect(page).toHaveURL(/\/money\?month=\d{4}-\d{2}$/);
  await expect(page.locator(".m-figures")).toContainText("Paid to you0 CKB");
  await page.goto("/money?month=1999-01");
  await expect(page.getByRole("heading", { name: /so far$/ })).toBeVisible();
  // The pocket names the same money with the same words and the same amount as Money.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("pocket-held")).toHaveText("Held for you: 2.97 CKB", { timeout: 180_000 });
  expect(errors).toEqual([]);
});
