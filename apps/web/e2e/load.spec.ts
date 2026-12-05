import { expect, test, type Page } from "@playwright/test";
import { addTipJar, hubChannel, person, startMining, onTestnet } from "./helpers";

const FANS = 10;

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

const pct = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] ?? 0;

/**
 * Load and concurrency (TEST-PLAN §3, Concurrency): ten fans at the same moment. The last unit of a
 * shop item goes to exactly one of them; ten simultaneous tips all land and add up exactly.
 * Run with TSUNAGU_LOAD=1 (it creates eleven pockets).
 */
test("ten fans at once: one wins the last unit, and ten tips all land exactly", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: eleven pockets at once; a dev-chain load test");
  test.skip(info.project.name !== "phone" || process.env.TSUNAGU_LOAD !== "1", "set TSUNAGU_LOAD=1");
  test.setTimeout(3_600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  await addTipJar(creator.page);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Shop item/ }).click();
  await creator.page.getByLabel("Item name").fill("Last sticker sheet");
  await creator.page.getByLabel("Price (CKB)").fill("2");
  await creator.page.getByLabel("In stock").fill("1");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-shop-block")).toBeVisible({ timeout: 60_000 });
  await serve(creator.page);

  const fans: Page[] = [];
  for (let i = 0; i < FANS; i++) fans.push((await person(await browser.newContext(info.project.use), `f${i}x`, errors)).page);

  // 1. The last unit: everyone opens the item, then all press Pay at the same moment.
  for (const f of fans) {
    await f.goto(`/${creator.handle}`);
    await f.getByTestId("shop-block").click();
    await expect(f.getByRole("button", { name: "Pay 2 CKB" })).toBeVisible();
  }
  await Promise.all(fans.map((f) => f.getByRole("button", { name: "Pay 2 CKB" }).click()));
  const outcome = await Promise.all(fans.map(async (f) => {
    await expect(f.locator(".alert, [data-testid='shop-order']").first()).toBeVisible({ timeout: 300_000 });
    return (await f.locator("[data-testid='shop-order']").count()) > 0 ? "won" : (await f.locator(".alert").textContent()) ?? "";
  }));
  expect(outcome.filter((o) => o === "won")).toHaveLength(1);
  // Everyone else was told plainly, and nothing was taken from them.
  expect(outcome.filter((o) => o !== "won").every((o) => /Sold out|Only 0 left/.test(o))).toBe(true);
  const afterSale = BigInt((await hubChannel(creatorChannel))!.remote_balance);

  // 2. Ten treats at the same moment.
  for (const f of fans) {
    await f.goto(`/${creator.handle}/treat`);
    await f.getByRole("button", { name: "1 CKB", exact: true }).click();
  }
  const started = Date.now();
  const times = await Promise.all(fans.map(async (f) => {
    await f.getByRole("button", { name: "Send 1 CKB treat" }).click();
    await expect(f.getByTestId("tip-paid")).toBeVisible({ timeout: 600_000 });
    return Date.now() - started;
  }));
  test.info().annotations.push({ type: "tip-seconds", description: `p50 ${(pct(times, 50) / 1000).toFixed(1)}s, p95 ${(pct(times, 95) / 1000).toFixed(1)}s, max ${(Math.max(...times) / 1000).toFixed(1)}s` });
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - afterSale, { timeout: 300_000 }).toBe(BigInt(FANS) * 99_000_000n);
  await stop();
  // Each of the nine who lost the last unit got one refusal (409, shown to them as "Sold out"),
  // which Chrome logs as a failed request. Nothing else may appear.
  const refusals = errors.filter((e) => /^f\dx: Failed to load resource: .*409/.test(e));
  expect(refusals).toHaveLength(FANS - 1);
  expect(errors.filter((e) => !refusals.includes(e))).toEqual([]);
});
