import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { hubChannel, onTestnet, person, startMining } from "./helpers";
import { addRusd } from "./rusd-helpers";

const RUSD = 100_000_000n;

/** A person with a pocket and `rusd` of RUSD in it; returns their page, handle and RUSD channel. */
async function rusdPerson(browser: Browser, info: TestInfo, label: string, errors: string[], rusd = "10 RUSD") {
  const p = await person(await browser.newContext(info.project.use), label, errors);
  const channel = await addRusd(p.page, rusd);
  return { ...p, channel };
}

/** The pocket screen open, so the pocket signs (both its channels). */
async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
  await expect(page.getByTestId("rusd-balance")).toBeVisible({ timeout: 60_000 });
}

const balanceOf = async (channel: string) => BigInt((await hubChannel(channel))!.remote_balance);

async function startRusdOrder(page: Page, title: string, price: string, target: number): Promise<string> {
  await page.goto("/home/orders/new");
  await page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
  await page.getByLabel("What are you ordering?").fill(title);
  await page.getByLabel("Price per person (RUSD)").fill(price);
  await page.getByLabel("People needed").fill(String(target));
  await page.getByRole("button", { name: "3 days", exact: true }).click();
  await expect(page.getByTestId("order-total")).toContainText("RUSD");
  await page.getByRole("button", { name: "Publish group order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  return page.url().split("/").pop() as string;
}

async function join(page: Page, handle: string, id: string, price: string) {
  await page.goto(`/${handle}/order/${id}`);
  await page.getByRole("button", { name: `Hold ${price} and join` }).click();
  await expect(page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
}

test.describe("RUSD beyond tip jars (dev chain)", () => {
  test.skip(onTestnet, "Dev chain only: testnet RUSD is not available yet (faucet)");

  test("a RUSD group order fills and settles; the hub moves exactly the price in RUSD", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_800_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rgc", errors);
    const id = await startRusdOrder(creator.page, "Risograph zine, run 4", "2", 2);
    await expect(creator.page.getByTestId("order-count")).toContainText("0 of 2");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-20-order.png`, fullPage: true });
    await serve(creator.page);
    const creatorBefore = await balanceOf(creator.channel);

    const fans = [await rusdPerson(browser, info, "rgf", errors), await rusdPerson(browser, info, "rgg", errors)];
    const fansBefore = await Promise.all(fans.map((f) => balanceOf(f.channel)));
    await fans[0]!.page.goto(`/${creator.handle}/order/${id}`);
    await expect(fans[0]!.page.getByRole("button", { name: "Hold 2 RUSD and join" })).toBeVisible();
    await fans[0]!.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-21-join.png`, fullPage: true });
    for (const f of fans) await join(f.page, creator.handle, id, "2 RUSD");
    await fans[1]!.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-22-held.png`, fullPage: true });
    // Held means held: nothing has reached the creator's RUSD yet.
    expect(await balanceOf(creator.channel)).toBe(creatorBefore);

    const anon = await (await browser.newContext(info.project.use)).newPage();
    await anon.goto(`/${creator.handle}`);
    await expect(anon.getByTestId("order-card")).toContainText("2 of 2 linked");
    await expect(anon.getByTestId("order-card")).toContainText("Join for 2 RUSD");
    await creator.page.goto(`/home/orders/${id}`);
    await expect(creator.page.getByTestId("order-filled")).toBeVisible({ timeout: 60_000 });
    await expect(creator.page.getByText("3.96 RUSD")).toBeVisible();
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-23-filled.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Confirm and charge everyone" }).click();
    await expect(creator.page.getByTestId("order-done")).toBeVisible({ timeout: 300_000 });
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-24-done.png`, fullPage: true });

    // Source of truth: the hub's RUSD channels. The creator gains 2 × 1.98 RUSD; each fan pays 2.
    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore, { timeout: 120_000 }).toBe(2n * 198_000_000n);
    for (const f of fans) await serve(f.page);
    for (const [i, f] of fans.entries()) {
      await expect.poll(async () => (fansBefore[i] as bigint) - (await balanceOf(f.channel)), { timeout: 120_000 }).toBe(2n * RUSD);
    }
    await fans[0]!.page.goto(`/${creator.handle}/order/${id}`);
    await expect(fans[0]!.page.getByTestId("order-paid")).toBeVisible({ timeout: 60_000 });
    await expect(fans[0]!.page.locator(".card").filter({ hasText: "linked" })).toContainText("2 RUSD");
    await fans[0]!.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-25-fan-paid.png`, fullPage: true });
    await stop();
    expect(errors).toEqual([]);
  });

  test("a RUSD group order closed early gives every RUSD back", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_500_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rcc", errors);
    const id = await startRusdOrder(creator.page, "Linocut prints", "3", 3);
    await serve(creator.page);
    const fan = await rusdPerson(browser, info, "rcf", errors);
    const fanBefore = await balanceOf(fan.channel);
    await join(fan.page, creator.handle, id, "3 RUSD");
    await serve(fan.page);
    await expect(fan.page.getByTestId("held-link")).toContainText("Held 3 RUSD in 1 thing");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-26-held-list.png`, fullPage: true });

    await creator.page.goto(`/home/orders/${id}`);
    await creator.page.getByRole("button", { name: "Close early and refund everyone" }).click();
    await expect(creator.page.getByTestId("close-early")).toContainText("get 3 RUSD back");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-27-close.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Close and refund everyone" }).click();
    await expect.poll(async () => (await (await creator.page.request.get(`/api/campaigns/${id}`)).json()).status, { timeout: 180_000 }).toBe("refunded");
    await fan.page.goto(`/${creator.handle}/order/${id}`);
    await expect(fan.page.getByTestId("order-returned")).toBeVisible({ timeout: 60_000 });
    await expect(fan.page.getByText("Your 3 RUSD goes back to your pocket", { exact: false })).toBeVisible();
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-28-returned.png`, fullPage: true });
    // Source of truth: the fan's RUSD on the hub is whole again.
    await serve(fan.page);
    await expect.poll(async () => balanceOf(fan.channel), { timeout: 180_000 }).toBe(fanBefore);
    await expect(fan.page.getByTestId("held-link")).toHaveCount(0);
    await stop();
    expect(errors).toEqual([]);
  });

  test("a RUSD shop sale: the buyer pays in RUSD, the creator gets it less 1%", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_200_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rsc", errors);
    await creator.page.goto("/home/add");
    await creator.page.getByRole("button", { name: /^Shop item/ }).click();
    await creator.page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await creator.page.getByLabel("Item name").fill("Enamel pin, RUSD edition");
    await creator.page.getByLabel("Price (RUSD)").fill("4");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-29-shop-editor.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
    await expect(creator.page).toHaveURL(/\/home$/, { timeout: 30_000 });
    await serve(creator.page);
    const creatorBefore = await balanceOf(creator.channel);

    const fan = await rusdPerson(browser, info, "rsf", errors);
    const fanBefore = await balanceOf(fan.channel);
    await fan.page.goto(`/${creator.handle}`);
    await expect(fan.page.getByTestId("shop-block")).toContainText("4 RUSD");
    await fan.page.getByTestId("shop-block").click();
    await expect(fan.page.getByTestId("shop-total")).toHaveText("4 RUSD");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-30-checkout.png`, fullPage: true });
    await fan.page.getByRole("button", { name: "Pay 4 RUSD" }).click();
    await expect(fan.page).toHaveURL(/\/shop-orders\//, { timeout: 240_000 });
    await expect(fan.page.getByText(/4 RUSD/).first()).toBeVisible({ timeout: 120_000 });
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-31-order.png`, fullPage: true });

    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore, { timeout: 120_000 }).toBe(396_000_000n);
    await expect.poll(async () => fanBefore - (await balanceOf(fan.channel)), { timeout: 120_000 }).toBe(4n * RUSD);
    await stop();
    expect(errors).toEqual([]);
  });
});
