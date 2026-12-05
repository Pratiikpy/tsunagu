import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addTipJar, person, startMining } from "./helpers";

/** Serious and critical problems on a page, by axe-core's WCAG 2.2 A and AA rules. */
async function problems(page: Page): Promise<string[]> {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.help} (${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")})`);
}

test("signed-out screens pass axe (WCAG 2.2 AA, serious and critical)", async ({ page }) => {
  const found: Record<string, string[]> = {};
  for (const path of ["/", "/start", "/signin", "/nobody-here-xyz"]) {
    await page.goto(path);
    const p = await problems(page);
    if (p.length) found[path] = p;
  }
  expect(found).toEqual({});
});

test("the main signed-in and paying screens pass axe", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  await addTipJar(creator.page);
  const found: Record<string, string[]> = {};
  const scan = async (page: Page, path: string) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const p = await problems(page);
    if (p.length) found[path] = p;
  };
  for (const path of ["/home", "/home/add", "/money", "/pocket", "/home/invoices", "/home/invoices/new", "/settle", "/clubs", "/home/split", "/helper", "/look"]) await scan(creator.page, path);
  const fan = await person(await browser.newContext(info.project.use), "v", errors);
  for (const path of [`/${creator.handle}`, `/${creator.handle}/treat`, `/${creator.handle}/wall`]) await scan(fan.page, path);
  await stop();
  expect(found).toEqual({});
});
