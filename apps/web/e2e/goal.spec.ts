import { expect, test } from "@playwright/test";
import { hubChannel, person, startMining } from "./helpers";

/** A funding goal fills on the amount held, not people; supporters pick their share. */
test("a goal is reached by two supporters with different shares and settles exactly", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  await creator.page.goto("/home/goals/new");
  await creator.page.getByLabel("What it's for").fill("A new sticker printer");
  await creator.page.getByLabel("Target (CKB)").fill("30");
  await creator.page.getByLabel("Smallest share (CKB)").fill("5");
  await creator.page.getByRole("button", { name: "Publish goal" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  await creator.page.getByRole("link", { name: "Go to my order" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
  const id = creator.page.url().split("/").pop() as string;
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);

  // Two supporters: 10 CKB and 25 CKB. 10 alone does not reach 30; together they pass it.
  const shares: Array<[string, string]> = [["v", "10 CKB"], ["w", "25 CKB"]];
  for (const [label, share] of shares) {
    const fan = await person(await browser.newContext(info.project.use), label, errors);
    await fan.page.goto(`/${creator.handle}/order/${id}`);
    await fan.page.getByRole("group", { name: "Your share" }).getByRole("button", { name: share, exact: true }).click();
    await fan.page.getByRole("button", { name: `Hold ${share} for the goal` }).click();
    await expect(fan.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
    // Each supporter reads their own share, not the share picker default (D-3: 25 held read "10").
    await fan.page.reload();
    await expect(fan.page.getByTestId("order-held")).toContainText(`Your ${share}`);
    if (label === "v") {
      const anon = await (await browser.newContext(info.project.use)).newPage();
      await anon.goto(`/${creator.handle}`);
      await expect(anon.getByTestId("goal-card")).toContainText("10 of 30 CKB");
      await anon.screenshot({ path: `e2e-shots/${info.project.name}-44-goal-card.png`, fullPage: true });
    }
  }
  await creator.page.goto(`/home/orders/${id}`);
  await expect(creator.page.getByTestId("order-count")).toHaveText("35 of 30 CKB", { timeout: 60_000 });
  // A goal counts supporters and money, never places (M-2: it read "2 of 0 joined" and "It's full!").
  await expect(creator.page.getByText("2 supporters · 35 CKB held")).toBeVisible();
  await expect(creator.page.getByTestId("order-filled")).toContainText("Goal reached!");
  await expect(creator.page.getByTestId("order-filled")).not.toContainText("full");
  await expect(creator.page.getByText(/of 0 joined/)).toHaveCount(0);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-44b-goal-reached-creator.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "Confirm and charge everyone" }).click();
  await expect(creator.page.getByTestId("order-done")).toContainText("Everyone's charged", { timeout: 300_000 });
  // The joiners list shows each supporter's own share, not the smallest one.
  const rows = creator.page.locator(".activity li");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "10 CKB" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "25 CKB" })).toHaveCount(1);
  // Hub: the creator received 9.9 + 24.75 CKB exactly (each share less its 1% fee).
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(990_000_000n + 2_475_000_000n);
  await stop();
  expect(errors).toEqual([]);
});
