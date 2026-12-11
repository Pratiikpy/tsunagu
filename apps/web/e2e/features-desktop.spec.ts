import { expect, test } from "@playwright/test";
import { person } from "./helpers";

/** The new screens at desktop width (1440): nothing overflows and every one renders without errors. */
test("the new screens hold together at desktop width", async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "desktop only");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const ctx = await browser.newContext(info.project.use);
  const me = await person(ctx, "dk", errors);
  for (const [path, testId] of [["/purchases", "purchases-empty"], ["/activity", "activity-empty"], ["/home/orders/new", "join-ask"]] as const) {
    await me.page.goto(path);
    await expect(me.page.getByTestId(testId)).toBeVisible();
    expect(await me.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path} fits`).toBe(true);
    await me.page.screenshot({ path: `e2e-shots/${info.project.name}-features${path.replace(/\//g, "-")}.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});
