import { expect, test } from "@playwright/test";
import { addTipJar, person, startMining } from "./helpers";

/** Stats (C_Stats): earnings by block and week, orders, refunds and visits, from real payments. */
test("stats show what a treat earned, this week, and the page visits that came in", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "st", errors);
  await addTipJar(creator.page);
  await creator.page.goto("/home/stats");
  await expect(creator.page.getByTestId("stats-by-block")).toContainText("Nothing paid yet");
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });

  // Three visits arrive from X (t.co) and the fan opens the treat page; the creator's own views and
  // link prefetches don't count.
  const visitor = await (await browser.newContext(info.project.use)).newPage();
  await visitor.goto(`/${creator.handle}`, { referer: "https://t.co/abc" });
  await visitor.goto(`/${creator.handle}`, { referer: "https://t.co/def" });
  // A shared link to one of her pages counts too, not only the bare page (QA area F, finding 5).
  await visitor.goto(`/${creator.handle}/treat`, { referer: "https://t.co/ghi" });
  const fan = await person(await browser.newContext(info.project.use), "su", errors);
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "5 CKB", exact: true }).click();
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });

  const stats = await creator.page.context().newPage();
  await stats.goto("/home/stats");
  await expect(stats.getByTestId("stats-by-block")).toContainText("Treat");
  await expect(stats.getByTestId("stats-by-block")).toContainText("4.95 CKB");
  await expect(stats.getByTestId("stats-by-week")).toContainText("This week so far: 4.95 CKB");
  await expect(stats.getByTestId("stats-visits")).toContainText("4 page visits");
  await expect(stats.getByTestId("stats-visits")).toContainText("1 person paid you this month");
  await expect(stats.getByTestId("stats-visits")).toContainText("most came from X");
  await stats.screenshot({ path: `e2e-shots/${info.project.name}-95-stats.png`, fullPage: true });
  // What a phone shows at the bottom: the last card fully above the nav.
  await stats.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await stats.screenshot({ path: `e2e-shots/${info.project.name}-96-stats-bottom.png` });
  const card = await stats.getByTestId("stats-visits").boundingBox();
  const nav = await stats.getByRole("navigation", { name: "Main" }).boundingBox();
  expect(card!.y + card!.height).toBeLessThanOrEqual(nav!.y + 1);
  await stop();
  expect(errors).toEqual([]);
});
