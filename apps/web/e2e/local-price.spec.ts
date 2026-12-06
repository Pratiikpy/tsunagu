import { expect, test } from "@playwright/test";
import { formatCkb, localToShannons, platformFee } from "@tsunagu/core";
import { addTipJar, hubChannel, person, startMining } from "./helpers";

/**
 * ADR-9 amended (6 Dec): a creator prices a tip jar in US dollars. Fans see today's CKB for it,
 * the payment charges exactly that, and the creator's editor keeps the dollar amount.
 */
test("a tip jar priced in dollars charges today's CKB for it", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "lp", errors);
  await addTipJar(creator.page, async (page) => {
    await page.getByLabel("Price in").selectOption("usd");
    await page.getByLabel("Amount 1").fill("0.20");
    for (const n of [2, 3, 4]) await page.getByLabel(`Amount ${n}`).fill("");
    await expect(page.getByText("Amounts to offer (USD)")).toBeVisible();
  });

  // The editor reopens in dollars.
  await creator.page.goto("/home");
  await creator.page.getByRole("link", { name: /^Edit / }).first().click();
  await expect(creator.page.getByLabel("Price in")).toHaveValue("usd");
  await expect(creator.page.getByLabel("Amount 1")).toHaveValue("0.20");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-local-price-editor.png`, fullPage: true });
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);

  // The fan sees today's CKB for $0.20 and pays exactly that.
  const fan = await person(await browser.newContext(info.project.use), "lq", errors);
  // The jar's one amount button shows today's CKB for $0.20. Rates refresh every ten minutes, so the
  // rate is read just before and just after the page renders: the amount shown must be exactly the
  // conversion at one of them (the page can't have used any other rate).
  const rate = async () => ((await (await fan.page.request.get("/api/rates")).json()) as { perCkb: { usd: number } }).perCkb.usd;
  const rateBefore = await rate();
  await fan.page.goto(`/${creator.handle}/treat`);
  const button = fan.page.locator("button.amount").first();
  const label = ((await button.textContent()) ?? "").trim();
  const rateAfter = await rate();
  const shown = BigInt(Math.round(Number(label.replace(/[^0-9.]/g, "")) * 1e8));
  expect(label).toBe(`${formatCkb(shown)} CKB`);
  const candidates = [localToShannons(20n, "usd", rateBefore), localToShannons(20n, "usd", rateAfter)];
  expect(candidates).toContain(shown);
  const expected = shown;
  await button.click();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-local-price-treat.png`, fullPage: true });
  await fan.page.getByRole("button", { name: `Send ${label} treat` }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 300_000 });

  // Source of truth: the hub credits the creator the price less the 1% fee (rounded down).
  const fee = platformFee(expected, 100).fee;
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(expected - fee);
  await stop();
  expect(errors).toEqual([]);
});
