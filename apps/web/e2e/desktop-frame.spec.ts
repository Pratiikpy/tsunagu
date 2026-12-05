import { expect, test } from "@playwright/test";

/** On desktop, app screens sit in a framed card; signed-out screens and the 404 render cleanly at 1280 px. */
test("app screens are framed on desktop and nothing overflows", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) errors.push(m.text()); });
  for (const [path, name] of [["/start", "start"], ["/signin", "signin"], ["/nobody-here-xyz", "404"]] as const) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const frame = await page.locator(".phone").first().evaluate((el) => getComputedStyle(el).borderRadius).catch(() => "");
    expect(frame).toBe("32px");
    await page.screenshot({ path: `e2e-shots/desktop-57-${name}.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});
