import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, person, startMining } from "./helpers";

/**
 * QA area A, finding 4 (8 Dec): a sale made within 25 s of the creator's pocket closing went to the
 * closed phone (it still counted as connected), even with the helper on, and the fan sat on
 * "Confirming…" for minutes. A pocket now says it is gone the moment its screen is left or its
 * page hides or closes, so the server stops sending it sales at once.
 *
 * Read from the database (pockets.last_seen_at decides "connected" for every sale: within
 * CONNECTED_MS, 25 s) and, at the end, from the access-for-apps address, which quotes (402) only
 * while the creator can receive and answers 503 when nobody can.
 */

const CONNECTED_MS = 25_000;

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

test("a pocket that is left, hidden or closed stops counting as connected at once", async ({ browser }, info) => {
  test.skip(onTestnet, "dev chain only: it reads the server's database");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const context = await browser.newContext(info.project.use);
  const creator = await person(context, "pr", errors);
  const page = creator.page;
  /** Would a sale be sent to this pocket right now? */
  const connected = async () => {
    const r = await db.query("select p.last_seen_at from pockets p join users u on u.id = p.user_id where u.handle = $1 and p.role = 'main' and p.status = 'active'", [creator.handle]);
    const seen = (r.rows[0] as { last_seen_at: Date | null } | undefined)?.last_seen_at;
    return !!seen && Date.now() - seen.getTime() < CONNECTED_MS;
  };

  // 1. Serving: connected. Leaving the pocket screen: away within seconds, not 25.
  await serve(page);
  await expect.poll(connected, { timeout: 30_000 }).toBe(true);
  await page.goto("/home");
  await expect.poll(connected, { timeout: 8_000, intervals: [250] }).toBe(false);

  // 2. Serving again, then the page hides (the phone locks or another app comes up): away.
  await serve(page);
  await expect.poll(connected, { timeout: 30_000 }).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(connected, { timeout: 4_000, intervals: [250] }).toBe(false);
  // Visible again: the pocket's next call marks it present.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(connected, { timeout: 30_000 }).toBe(true);

  // 3. The tab is closed outright: away, and apps are told nobody can receive (no helper here).
  const other = await context.newPage();
  await page.close({ runBeforeUnload: true });
  await expect.poll(connected, { timeout: 4_000, intervals: [250] }).toBe(false);
  // Something for apps to read: access with nothing to read can't be turned on (QA area E, finding 4).
  await other.goto("/home/add");
  await other.getByRole("button", { name: /^Shop item/ }).click();
  await other.getByLabel("Item name").fill("Winter sticker pack");
  await other.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(other.getByTestId("home-shop-block")).toBeVisible({ timeout: 60_000 });
  await other.goto("/home/add");
  await other.getByRole("button", { name: /^Access for apps/ }).click();
  await expect(other).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/);
  const address = new URL((await other.getByTestId("api-address").textContent())!).pathname;
  await other.getByRole("button", { name: "Save and turn it on" }).click();
  await expect(other.getByTestId("home-api-block")).toContainText("On");
  expect((await other.request.get(address)).status()).toBe(503);
  await db.end();
  await stop();
  expect(errors).toEqual([]);
});
