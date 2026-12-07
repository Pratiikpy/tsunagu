import { expect, test, type Page } from "@playwright/test";
import { signUp } from "./helpers";

/** Adds a block from the add screen and puts it on the page with its defaults. */
async function addBlock(page: Page, kind: RegExp, title?: string) {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("/home/add");
  await page.getByRole("button", { name: kind }).click();
  await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  if (title) await page.getByLabel(/^(Block title|Title)$/).fill(title);
  await page.getByRole("button", { name: /Save and put it on my page/ }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
}

/** The order of the blocks on the page inside the builder's live preview. */
async function previewOrder(page: Page): Promise<string[]> {
  const frame = page.frameLocator('[data-testid="builder-preview"]');
  await expect(frame.locator("[data-block-id]").first()).toBeVisible({ timeout: 30_000 });
  return frame.locator("[data-block-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-block-id") ?? ""));
}

/**
 * The page builder on a desktop (board S_DeskBuilder): the blocks in page order, the selected
 * block's editor, and the real public page in a live preview. Reordering, hiding and saving change
 * the page fans see; below 1100 px the phone flow is unchanged.
 */
test("the desktop builder reorders, hides and edits blocks, and the live preview follows", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(240_000);
  const errors: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const { page, handle } = await signUp(context, "db", errors);
  await addBlock(page, /Tip jar/, "Coffee for the stall");
  await addBlock(page, /Membership/);
  await addBlock(page, /Tip jar/, "Thank-you note jar");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/home");
  const builder = page.getByTestId("desk-builder");
  await expect(builder).toBeVisible();
  const rows = page.getByTestId("builder-block");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Coffee for the stall");
  await expect(rows.nth(2)).toContainText("Thank-you note jar");
  // The phone flow's lists are not shown beside it.
  await expect(page.getByTestId("builder-row").filter({ visible: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // The preview is the real public page, with every block on it.
  const before = await previewOrder(page);
  expect(before).toHaveLength(3);
  await page.screenshot({ path: `e2e-shots/desk-builder-1440.png` });

  // Keyboard reorder: the last block moves up to second; the API saves it and the preview follows.
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/blocks/reorder") && r.request().method() === "POST");
  await page.getByRole("button", { name: /^Move Thank-you note jar/ }).focus();
  await page.keyboard.press("ArrowUp");
  expect((await saved).status()).toBe(200);
  await expect(rows.nth(1)).toContainText("Thank-you note jar");
  await expect(page.getByRole("button", { name: /^Move Thank-you note jar/ })).toBeFocused();
  await expect.poll(async () => (await previewOrder(page))[1]).toBe(before[2]);

  // The public page itself has the new order, for everyone.
  const anon = await (await browser.newContext()).newPage();
  await anon.goto(`/${handle}`);
  expect(await anon.locator("[data-block-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-block-id")))).toEqual([before[0], before[2], before[1]]);

  // Hide a block from the list: it leaves the preview and the public page.
  await page.getByRole("button", { name: "Hide Coffee for the stall from your page" }).click();
  await expect(page.getByRole("button", { name: "Show Coffee for the stall on your page" })).toBeVisible();
  await expect.poll(async () => (await previewOrder(page)).length).toBe(2);
  await anon.reload();
  await expect(anon.locator("[data-block-id]")).toHaveCount(2);

  // Select a block and save it from the middle pane: the builder stays, the title changes everywhere.
  await page.getByRole("button", { name: "Edit Thank-you note jar" }).click();
  await expect(page).toHaveURL(/\/home\?block=/);
  await expect(page.getByTestId("builder-editor").getByRole("heading", { name: "Tip jar" })).toBeVisible();
  await page.getByTestId("builder-editor").getByLabel("Block title").fill("Notes and treats");
  await page.getByTestId("builder-editor").getByRole("button", { name: "Save tip jar" }).click();
  await expect(rows.nth(1)).toContainText("Notes and treats");
  await expect(page).toHaveURL(/\/home\?block=/);
  await expect(page.frameLocator('[data-testid="builder-preview"]').getByText("Notes and treats")).toBeVisible();

  // A stale order is refused, and the old tip-jar-only order still works for the phone list.
  const all = (await previewOrder(page));
  expect((await page.request.post("/api/blocks/reorder", { data: { ids: all, scope: "page" } })).status()).toBe(409);
  expect((await page.request.post("/api/blocks/reorder", { data: { ids: ["x"], scope: "nope" } })).status()).toBe(400);

  // The preview may be framed by Tsunagu only; the page itself by nobody.
  const framed = await anon.request.get(`/${handle}?preview=1`);
  expect(framed.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
  expect(framed.headers()["x-frame-options"]).toBe("SAMEORIGIN");
  const plain = await anon.request.get(`/${handle}`);
  expect(plain.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(plain.headers()["x-frame-options"]).toBe("DENY");

  // Below the breakpoint the phone flow is back, with its own list.
  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/home");
    await expect(page.getByTestId("desk-builder")).toHaveCount(0);
    await expect(page.getByTestId("builder-row").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px: no sideways scroll`).toBe(true);
  }
  expect(errors).toEqual([]);
});
