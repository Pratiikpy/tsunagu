import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

/** Creator onboarding and the tip jar block, end to end. No chain needed: no money moves here. */
test("a creator picks a look, builds a tip jar, and fans see exactly what she set", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(240_000);
  const errors: string[] = [];
  const creator = await signUp(await browser.newContext(info.project.use), "k", errors, "Notebook");
  const page = creator.page;
  await expect(page.getByRole("heading", { name: `Welcome, ${creator.handle}!` })).toBeVisible();
  await expect(page.getByText("Notebook look")).toBeVisible();
  await expect(page.getByRole("link", { name: /Add your first block/ })).toBeVisible();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-20-welcome.png`, fullPage: true });

  // Before any block the public page is the empty state.
  const anonCtx = await browser.newContext(info.project.use);
  const anon = await anonCtx.newPage();
  await anon.goto(`/${creator.handle}`);
  await expect(anon.getByTestId("page-empty")).toContainText("Nothing here yet");
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-21-empty-page.png`, fullPage: true });

  // Her tip jar: two fixed amounts, no own amount, no notes, a thank-you.
  await page.getByRole("link", { name: /Add your first block/ }).click();
  await page.getByRole("button", { name: /Tip jar/ }).click();
  await page.getByLabel("Block title").fill("Buy me a matcha");
  for (let i = 1; i <= 4; i++) await page.getByLabel(`Amount ${i}`).fill("");
  await page.getByLabel("Amount 1").fill("20");
  await page.getByLabel("Amount 2").fill("2");
  await page.getByLabel(/Any amount/).uncheck();
  await page.getByLabel(/Messages with tips/).uncheck();
  await page.getByLabel("Thank-you note").fill("ありがとう, see you at the next market!");
  await expect(page.getByLabel("What fans see")).toContainText("2 CKB");
  await page.screenshot({ path: `e2e-shots/${info.project.name}-22-edit-tip.png`, fullPage: true });
  // A bad amount is caught before saving.
  await page.getByLabel("Amount 3").fill("abc");
  await expect(page.getByRole("alert").filter({ hasText: "Amounts are numbers of CKB" })).toBeVisible();
  await page.getByLabel("Amount 3").fill("");
  await page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByTestId("builder-row")).toHaveCount(1);
  await expect(page.getByTestId("builder-row")).toContainText("Live");
  await page.screenshot({ path: `e2e-shots/${info.project.name}-23-builder.png`, fullPage: true });

  // Fans see her look, her title, her amounts sorted, and nothing she turned off.
  await anon.goto(`/${creator.handle}`);
  await expect(anon.locator(".phone")).toHaveClass(/theme-notebook/);
  await expect(anon.getByRole("link", { name: /Buy me a matcha/ })).toContainText("from 2 CKB");
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-24-notebook-page.png`, fullPage: true });
  await anon.getByRole("link", { name: /Buy me a matcha/ }).click();
  await expect(anon.getByRole("heading", { name: "Buy me a matcha" })).toBeVisible();
  // Each button reads its amount, with the fan's own money on its own line under it (.amount .local-price is display: block).
  const amounts = anon.getByRole("group", { name: "Treat amount" }).getByRole("button");
  await expect(amounts).toHaveText([/^2 CKB/, /^20 CKB/]);
  await expect(amounts.locator(".local-price")).toHaveCount(2);
  await expect(anon.getByLabel("Or your own amount")).toHaveCount(0);
  await expect(anon.getByLabel("Say something nice (optional)")).toHaveCount(0);
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-25-notebook-treat.png`, fullPage: true });

  // The server holds the same line, whatever a client sends.
  const fan = await signUp(await browser.newContext(info.project.use), "q", errors);
  const blockId = new URL(anon.url()).searchParams.get("b") ?? (await anon.evaluate(() => document.location.search)).slice(3);
  const post = (body: Record<string, unknown>) => fan.page.request.post("/api/payment-requests", { data: body, headers: { "idempotency-key": crypto.randomUUID() } });
  const refused = async (body: Record<string, unknown>) => {
    const r = await post(body);
    return { status: r.status(), error: ((await r.json()) as { error?: string }).error };
  };
  expect(await refused({ handle: creator.handle, blockId, price: "700000000" })).toEqual({ status: 400, error: "This tip jar takes 2 CKB, 20 CKB" });
  expect(await refused({ handle: creator.handle, blockId, price: "200000000", message: "hi" })).toEqual({ status: 400, error: "This tip jar doesn't take notes" });
  expect((await refused({ handle: creator.handle, blockId: "00000000-0000-0000-0000-000000000000", price: "200000000" })).status).toBe(404);
  expect((await refused({ handle: creator.handle, price: "200000000" })).status).toBe(400);

  // A second jar, moved to the top; then the first one hidden.
  await page.goto("/home/add");
  await page.getByRole("button", { name: /Tip jar/ }).click();
  await page.getByLabel("Block title").fill("Support the stall");
  await page.getByRole("button", { name: "Save and put it on my page" }).click();
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/blocks/reorder") && r.status() === 200);
  await page.getByRole("button", { name: "Move Support the stall up" }).click();
  await saved;
  await expect(page.getByTestId("builder-row").first()).toContainText("Support the stall");
  // Every kind of block moves on the phone, not only tip jars: a shop item goes to the top and stays.
  const shopItem = ((await (await page.request.post("/api/blocks", { data: { type: "shop_item" } })).json()) as { id: string }).id;
  // Saved once, as its editor would: a block nobody has saved stays out of the list (ADR-160).
  expect((await page.request.patch(`/api/blocks/${shopItem}`, { data: { title: "New item", config: { price: "1000000000", stock: 10, description: "", maxPerOrder: 5, photo: null,
    delivery: [{ id: "meetup", kind: "meetup", label: "Meet-up by the station", fee: "0" }] } } })).status()).toBe(200);
  await page.goto("/home");
  const rows = page.getByTestId("builder-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.last()).toHaveAttribute("data-kind", "shop_item");
  for (let i = 0; i < 2; i++) {
    const moved = page.waitForResponse((r) => r.url().endsWith("/api/blocks/reorder") && r.status() === 200);
    await page.getByRole("button", { name: "Move New item up" }).click();
    await moved;
  }
  await page.reload();
  await expect(rows.first()).toHaveAttribute("data-kind", "shop_item");
  await page.screenshot({ path: `e2e-shots/${info.project.name}-26-reorder-any-kind.png`, fullPage: true });
  expect((await page.request.delete(`/api/blocks/${shopItem}`)).status()).toBe(200);
  await page.goto("/home");
  await anon.goto(`/${creator.handle}`);
  await expect(anon.locator(".block-row")).toHaveText([/Support the stall/, /Buy me a matcha/]);
  await page.getByRole("link", { name: "Edit Buy me a matcha" }).click();
  await page.getByRole("button", { name: "Hide from page" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await anon.goto(`/${creator.handle}`);
  await expect(anon.locator(".block-row")).toHaveText([/Support the stall/]);
  expect((await refused({ handle: creator.handle, blockId, price: "200000000" })).status).toBe(404);

  expect(errors).toEqual([]);
});
