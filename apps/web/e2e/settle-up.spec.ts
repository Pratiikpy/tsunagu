import { expect, test, type Page } from "@playwright/test";
import { hubChannel, person, startMining } from "./helpers";

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

/**
 * Settle-up: three friends share two expenses; Tsunagu simplifies the debts; one pays from their
 * pocket, the receiver gets the exact amount owed (the payer covers the network fee), and the
 * payer's balance clears to zero.
 */
test("three friends settle a tab: debts simplify and a real payment clears one exactly", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const you = await person(await browser.newContext(info.project.use), "a", errors);
  const youChannel = (await you.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const ren = await person(await browser.newContext(info.project.use), "b", errors);
  const mika = await person(await browser.newContext(info.project.use), "c", errors);

  await you.page.goto("/settle");
  await you.page.getByLabel("New tab").fill("Osaka trip");
  await you.page.getByRole("button", { name: "Start a tab" }).click();
  await expect(you.page).toHaveURL(/\/settle\/[0-9a-f-]{36}$/);
  const tabUrl = new URL(you.page.url()).pathname;
  const invite = new URL((await you.page.getByTestId("pay-link").textContent())!).pathname;
  for (const friend of [ren, mika]) {
    await friend.page.goto(invite);
    await friend.page.getByRole("button", { name: "Join Osaka trip" }).click();
    await expect(friend.page).toHaveURL(new RegExp(`${tabUrl}$`));
  }

  // You paid 30 CKB for dinner (all three); ren paid 12 CKB for the train (all three).
  await you.page.reload();
  await you.page.getByLabel("What for").fill("Dinner");
  await you.page.getByLabel("Amount (CKB)").fill("30");
  await you.page.getByRole("button", { name: "Add expense" }).click();
  await expect(you.page.getByTestId("expense")).toHaveCount(1);
  await ren.page.reload();
  await ren.page.getByLabel("What for").fill("Train");
  await ren.page.getByLabel("Amount (CKB)").fill("12");
  await ren.page.getByRole("button", { name: "Add expense" }).click();
  await expect(ren.page.getByTestId("expense")).toHaveCount(2);

  // Balances: you +16, ren −2, mika −14. Simplified to two payments (instead of four).
  await you.page.reload();
  await expect(you.page.getByTestId("my-balance")).toContainText("you're owed 16 CKB");
  await expect(you.page.getByTestId("my-balance")).toContainText("2 payments instead of 4");
  await mika.page.reload();
  await expect(mika.page.getByTestId("my-debt")).toContainText("You owe");
  await expect(mika.page.getByTestId("my-debt")).toContainText("14 CKB");
  await mika.page.screenshot({ path: `e2e-shots/${info.project.name}-53-settle-up.png`, fullPage: true });

  // You keep your pocket open to receive; mika pays. You get exactly 14 CKB; mika's tab clears.
  await serve(you.page);
  const before = BigInt((await hubChannel(youChannel))!.remote_balance);
  // The button names exactly what leaves mika's pocket: the 14 CKB plus Tsunagu's 1%, which mika covers.
  await expect(mika.page.getByTestId("settle-breakdown")).toContainText("gets the full 14 CKB. You pay 14.14141414 CKB");
  await mika.page.getByRole("button", { name: /^Pay 14\.14141414 CKB to / }).click();
  await expect(mika.page.locator(".alert, [data-testid='settlement'][data-status='paid']").first()).toBeVisible({ timeout: 300_000 });
  await expect(mika.page.locator(".alert")).toHaveCount(0);
  await expect(mika.page.getByTestId("my-balance")).toHaveAttribute("data-balance", "0", { timeout: 60_000 });
  await expect.poll(async () => BigInt((await hubChannel(youChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(1_400_000_000n);
  // Ren still owes 2; nobody else can pay mika's debt again, and an outsider sees nothing.
  await ren.page.reload();
  await expect(ren.page.getByTestId("my-debt")).toContainText("2 CKB");
  const outsider = await person(await browser.newContext(info.project.use), "d", errors);
  expect((await outsider.page.request.get(tabUrl)).status()).toBe(404);
  expect((await mika.page.request.post(`/api/ledgers${tabUrl.replace("/settle", "")}/settle`, { data: { to: "nobody" } })).status()).toBe(409);
  await stop();
  expect(errors).toEqual([]);
});
