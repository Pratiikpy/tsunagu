import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { addTipJar, onTestnet, person, startMining } from "./helpers";

/**
 * T-7 rerun on the pruned pocket: 21 payments in a row from one browser pocket. Before signer-state
 * pruning each payment got slower (1.6 s to 7-12 s over 21 items); now the last payments must take
 * no longer than the first ones, within noise. Times go to e2e-shots/timing-21.json.
 */
test("twenty-one payments in a row stay as fast as the first", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: 21 payments; testnet timing is measured by T-4/T-5");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_800_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "tc", errors);
  await addTipJar(creator.page, async (page) => {
    await page.getByLabel("Amount 1").fill("1");
    for (const n of [2, 3, 4]) await page.getByLabel(`Amount ${n}`).fill("");
  });
  const fan = await person(await browser.newContext(info.project.use), "td", errors);
  const times: number[] = [];
  for (let i = 0; i < 21; i++) {
    await fan.page.goto(`/${creator.handle}/treat`);
    await fan.page.getByRole("button", { name: "1 CKB", exact: true }).click();
    const started = Date.now();
    await fan.page.getByRole("button", { name: "Send 1 CKB treat" }).click();
    await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
    times.push((Date.now() - started) / 1000);
  }
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;
  const first = median(times.slice(0, 5));
  const last = median(times.slice(-5));
  writeFileSync("e2e-shots/timing-21.json", JSON.stringify({ seconds: times, firstMedian: first, lastMedian: last }, null, 2));
  // No growth: the last five take at most 1.5× the first five, plus a second of noise.
  expect(last).toBeLessThanOrEqual(first * 1.5 + 1);
  await stop();
  expect(errors).toEqual([]);
});
