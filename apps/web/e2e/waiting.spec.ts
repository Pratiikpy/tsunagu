import { expect, test } from "@playwright/test";
import { addTipJar, hubChannel, person, startMining } from "./helpers";

/**
 * T-16 at product level: the creator is away, so her pocket's hub runtime sleeps and the treat
 * waits at the hub. The fan sees Waiting with the time it would come back. The creator opens her
 * pocket, the treat is accepted, and the fan's screen turns Paid.
 */
test("a treat to an offline creator waits, then lands when she comes back", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stopMining = startMining();
  const creator = await person(await browser.newContext(info.project.use), "w", errors);
  await addTipJar(creator.page);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);
  // She leaves: her pocket stops talking to the hub. After a minute she counts as away.
  await creator.page.goto("/home");
  const fan = await person(await browser.newContext(info.project.use), "v", errors);
  await fan.page.waitForTimeout(65_000);

  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-waiting")).toBeVisible({ timeout: 120_000 });
  await expect(fan.page.getByTestId("tip-waiting")).toContainText(`Waiting for ${creator.handle} to come online`);
  await expect(fan.page.getByText("If not accepted by")).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-16-waiting.png`, fullPage: true });

  // She comes back and opens her pocket: the treat is delivered and accepted.
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 60_000 }).toBe(495_000_000n);

  await stopMining();
  expect(errors).toEqual([]);
});
