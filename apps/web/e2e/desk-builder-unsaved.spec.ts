import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, signUp } from "./helpers";

async function storedTitle(id: string): Promise<string> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    return (await db.query("select title from blocks where id = $1", [id])).rows[0].title as string;
  } finally {
    await db.end();
  }
}

/** Adds a tip jar on the phone flow, titled, on the page; returns its id. */
async function addTipJar(page: Page, title: string): Promise<string> {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("/home/add");
  await page.getByRole("button", { name: /Tip jar/ }).click();
  await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const id = page.url().split("/").pop() as string;
  await page.getByLabel("Block title").fill(title);
  await page.getByRole("button", { name: /Save and put it on my page/ }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  return id;
}

/**
 * QA area B, findings 2, 3 and 10 on the desktop builder: unsaved edits are never dropped while the
 * header says "Saved", a hide that can't save leaves her in the builder, and a peso-priced tip
 * jar's preview shows what fans get.
 */
test("the desktop builder keeps unsaved edits, says they aren't saved, and stays put offline", async ({ browser }, info) => {
  test.skip(onTestnet, "No chain involved; one run on the dev chain covers it");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(240_000);
  const errors: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const { page } = await signUp(context, "du", errors);
  const first = await addTipJar(page, "Coffee for the stall");
  await addTipJar(page, "Sticker fund");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/home?block=${first}`);
  const saved = page.getByTestId("builder-saved");
  const editor = page.getByTestId("builder-editor");
  await expect(editor.getByLabel("Block title")).toHaveValue("Coffee for the stall");
  await expect(saved).toHaveText("Saved");

  // 3. A typed change: the header says so, and choosing another block asks first.
  await editor.getByLabel("Block title").fill("Coffee, typed not saved");
  await expect(saved).toHaveText("Changes not saved yet");
  await page.getByRole("button", { name: /^Sticker fund/ }).click();
  await expect(page.getByTestId("builder-unsaved")).toContainText("aren't saved yet");
  await page.screenshot({ path: "e2e-shots/desk-unsaved-1440.png" });
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(editor.getByLabel("Block title")).toHaveValue("Coffee, typed not saved");
  expect(page.url()).toContain(`block=${first}`);
  // Links out of the builder ask too.
  await page.getByRole("link", { name: "Add a block" }).click();
  await expect(page.getByTestId("builder-unsaved")).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  expect(new URL(page.url()).pathname).toBe("/home");
  // Typing it back as it was is not a change.
  await editor.getByLabel("Block title").fill("Coffee for the stall");
  await expect(saved).toHaveText("Saved");
  await editor.getByLabel("Block title").fill("Coffee, typed not saved");
  // Leaving without saving drops the change, as asked; nothing was written.
  await page.getByRole("button", { name: /^Sticker fund/ }).click();
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await expect(editor.getByLabel("Block title")).toHaveValue("Sticker fund");
  await expect(saved).toHaveText("Saved");
  expect(await storedTitle(first)).toBe("Coffee for the stall");

  // 3. Saved means saved: after Save the header says so and the database has it.
  await editor.getByLabel("Block title").fill("Sticker fund 2");
  await expect(saved).toHaveText("Changes not saved yet");
  await editor.getByRole("button", { name: /Save tip jar/ }).click();
  await expect(saved).toHaveText("Saved");
  await expect(page.getByTestId("builder-block").filter({ hasText: "Sticker fund 2" })).toHaveCount(1);

  // 2. Hiding a block with no connection: a sentence, and still in the builder.
  await context.setOffline(true);
  await page.getByRole("button", { name: /^Hide Coffee for the stall/ }).click();
  await expect(page.locator(".db-error")).toContainText(/couldn't be reached/);
  await page.waitForTimeout(1500); // the QA run was thrown out within 0.7 s
  await expect(page.getByTestId("desk-builder")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/home");
  await page.screenshot({ path: "e2e-shots/desk-offline-hide-1440.png" });
  await context.setOffline(false);

  // 10. A tip jar priced in pesos: the preview shows two amounts for two amounts, as fans get them.
  await page.getByRole("button", { name: /^Coffee for the stall/ }).click();
  await expect(editor.getByLabel("Block title")).toHaveValue("Coffee for the stall");
  await editor.getByTestId("price-unit-open").click();
  await editor.getByLabel("Price in").selectOption("php");
  await editor.getByLabel("Amount 1").fill("50");
  await editor.getByLabel("Amount 2").fill("100");
  await editor.getByLabel("Amount 3").fill("");
  await editor.getByLabel("Amount 4").fill("");
  const pills = editor.getByTestId("tip-preview-amounts").locator(".pill").filter({ hasNotText: "Your own amount" });
  await expect(pills).toHaveCount(2);
  await expect(pills.first()).toContainText(/CKB$/);
  await expect(pills.first()).not.toContainText(/\.\d{3}/);
  await expect(editor.getByTestId("tip-preview-local")).toContainText("₱50.00 · ₱100.00");
  await page.screenshot({ path: "e2e-shots/desk-peso-preview-1440.png" });

  expect(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|Failed to load resource/.test(e))).toEqual([]);
});
