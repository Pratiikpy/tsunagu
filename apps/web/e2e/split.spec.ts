import { expect, test } from "@playwright/test";
import { addTipJar, hubChannel, person, startMining } from "./helpers";

/**
 * Splits: a sale on a split block records the collaborator's share; the owner's open pocket sends
 * it as its own payment; the owner spends exactly the share, the collaborator receives it less the
 * 1% network fee, and the public receipt shows the share as paid.
 */
test("a split tip jar sends the collaborator their share, exactly, and the receipt shows it", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const yui = await person(await browser.newContext(info.project.use), "y", errors);
  const yuiChannel = (await yui.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const owner = await person(await browser.newContext(info.project.use), "u", errors);
  const ownerChannel = (await owner.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  await addTipJar(owner.page);

  // 30% of the tip jar's earnings go to yui; a made-up name is refused.
  await owner.page.goto("/home");
  await owner.page.getByTestId("split-link").click();
  await owner.page.getByLabel("Collaborator's Tsunagu name (1)").fill("nobody_here_xyz");
  await owner.page.getByRole("checkbox").first().check();
  await owner.page.getByRole("button", { name: "Save split" }).click();
  await expect(owner.page.locator(".alert")).toContainText("No one has the name");
  await owner.page.getByLabel("Collaborator's Tsunagu name (1)").fill(yui.handle);
  await owner.page.getByLabel("Their share (1)").fill("30");
  await expect(owner.page.getByTestId("split-mine")).toHaveText("70%");
  await owner.page.getByRole("button", { name: "Save split" }).click();
  await expect(owner.page.getByTestId("split-saved")).toBeVisible();

  // The owner's pocket stays open (it receives the tip and sends the share); so does yui's.
  await owner.page.goto("/pocket");
  await owner.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(owner.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
  const ownerStart = BigInt((await hubChannel(ownerChannel))!.remote_balance);
  const yuiStart = BigInt((await hubChannel(yuiChannel))!.remote_balance);

  const fan = await person(await browser.newContext(info.project.use), "v", errors);
  await fan.page.goto(`/${owner.handle}/treat`);
  await fan.page.getByRole("button", { name: "10 CKB", exact: true }).click();
  await fan.page.getByRole("button", { name: "Send 10 CKB treat" }).click();
  await expect(fan.page.locator(".alert, [data-testid='tip-paid']").first()).toBeVisible({ timeout: 300_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);

  // The tip lands (9.9 CKB); the share is 30% of that, 2.97 CKB, sent from the owner's pocket.
  // yui receives 2.97 less 1% = 2.9403 CKB; the owner ends with 9.9 − 2.97 = 6.93 CKB.
  await expect.poll(async () => BigInt((await hubChannel(yuiChannel))!.remote_balance) - yuiStart, { timeout: 180_000 }).toBe(294_030_000n);
  await expect.poll(async () => BigInt((await hubChannel(ownerChannel))!.remote_balance) - ownerStart, { timeout: 120_000 }).toBe(693_000_000n);

  // The tip's public receipt shows the split, with yui's share paid.
  const receipt = (await fan.page.getByRole("link", { name: "See the receipt" }).getAttribute("href"))!;
  const anon = await (await browser.newContext(info.project.use)).newPage();
  await anon.goto(receipt);
  await expect(anon.getByTestId("receipt-split")).toContainText("Split between 2");
  await expect.poll(async () => { await anon.reload(); return anon.getByTestId("receipt-share").getAttribute("data-status"); }, { timeout: 90_000 }).toBe("paid");
  await expect(anon.getByTestId("receipt-share")).toContainText("2.97 CKB");
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-52-split-receipt.png`, fullPage: true });

  // The owner's Money adds up: the tip's row says what went on to yui and what she keeps, the same
  // 6.93 CKB as "Paid to you" (QA area E, finding 7: 9.9 in Latest beside 6.93 with no share shown).
  const money = await owner.page.context().newPage();
  await money.goto("/money");
  await expect(money.getByTestId("latest-shared")).toHaveText("9.9 CKB came in; 2.97 CKB of it is your collaborators' split share");
  // The row's own amount is what she kept, so paid rows add up to "Paid to you" (QA area F, finding 6).
  await expect(money.locator(".m-latest li", { has: money.getByTestId("latest-shared") }).locator(".m-amount")).toHaveText("6.93 CKB");
  await money.screenshot({ path: `e2e-shots/${info.project.name}-52b-split-owner-money.png`, fullPage: true });
  await money.close();
  await stop();
  expect(errors).toEqual([]);
});
