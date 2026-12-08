import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, hubChannel, person, startMining } from "./helpers";

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

/**
 * Membership: join, nothing renews by itself, renewal opens near the month's end and continues the
 * month, a member can stop and keeps perks to the end, and the creator is paid exactly each month.
 * Time is moved by editing the period end in the dev database; everything else is real.
 */
test("a membership is joined, renewed only by approval, and stopped with perks to the month's end", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;

  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Membership/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("Club name").fill("Sticker club");
  await creator.page.getByLabel("Monthly price (CKB)").fill("3");
  await creator.page.getByLabel("Perk 1").fill("A members-only mini sheet each month");
  await creator.page.getByRole("button", { name: "Add a perk" }).click();
  await creator.page.getByLabel("Perk 2").fill("Early spots in group orders");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-club-block")).toContainText("Live", { timeout: 60_000 });
  await serve(creator.page);
  const start = BigInt((await hubChannel(creatorChannel))!.remote_balance);
  const gained = async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - start;

  const fan = await person(await browser.newContext(info.project.use), "v", errors);
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("club-block").click();
  await expect(fan.page).toHaveURL(/\/club\?b=[0-9a-f-]{36}$/);
  const clubUrl = new URL(fan.page.url());
  const blockId = clubUrl.searchParams.get("b")!;
  await fan.page.getByRole("button", { name: "Join for 3 CKB" }).click();
  await expect(fan.page.locator(".alert, [data-testid='club'][data-state='active']").first()).toBeVisible({ timeout: 300_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  await expect.poll(gained, { timeout: 120_000 }).toBe(297_000_000n);
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-51-club-joined.png`, fullPage: true });

  // Nothing can be charged before renewal opens: the API refuses a second month now.
  expect((await fan.page.request.post(`/api/memberships/${blockId}/pay`)).status()).toBe(409);
  const [{ current_period_end: firstEnd }] = (await db.query("select current_period_end from memberships where block_id = $1", [blockId])).rows as Array<{ current_period_end: Date }>;

  // A day before the month ends, renewal is due; approving continues the same month line.
  await db.query("update memberships set current_period_end = now() + interval '1 day' where block_id = $1", [blockId]);
  const dueEnd = ((await db.query("select current_period_end from memberships where block_id = $1", [blockId])).rows[0] as { current_period_end: Date }).current_period_end;
  await fan.page.goto("/clubs");
  await expect(fan.page.getByTestId("my-club")).toHaveAttribute("data-state", "renew_due");
  await fan.page.getByTestId("my-club").click();
  await fan.page.getByRole("button", { name: "Approve 3 CKB" }).click();
  await expect(fan.page.locator(".alert, [data-testid='club'][data-state='active']").first()).toBeVisible({ timeout: 300_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  await expect.poll(gained, { timeout: 120_000 }).toBe(594_000_000n);
  const renewed = (await db.query("select current_period_end, months_paid from memberships where block_id = $1", [blockId])).rows[0] as { current_period_end: Date; months_paid: number };
  expect(renewed.months_paid).toBe(2);
  const expected = new Date(dueEnd); expected.setUTCMonth(expected.getUTCMonth() + 1);
  expect(Math.abs(renewed.current_period_end.getTime() - expected.getTime())).toBeLessThan(3 * 86_400_000);
  expect(renewed.current_period_end.getTime()).toBeGreaterThan(firstEnd.getTime());

  // Stopping keeps the perks until the month ends; after it ends the membership has lapsed.
  await fan.page.getByRole("button", { name: "Stop renewing" }).click();
  await expect(fan.page.getByTestId("club")).toHaveAttribute("data-state", "cancelled");
  await expect(fan.page.getByTestId("club-period")).toContainText("Your perks last until");
  // QA area C, finding 8: a stopped member is never charged again for the month already paid.
  // The API refuses a charge, and "Keep my membership" resumes renewing with nothing taken.
  expect((await fan.page.request.post(`/api/memberships/${blockId}/pay`)).status()).toBe(409);
  await expect(fan.page.getByRole("button", { name: /^Rejoin/ })).toHaveCount(0);
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-52-club-stopped.png`, fullPage: true });
  const requestsBefore = Number((await db.query("select count(*) from payment_requests where block_id = $1", [blockId])).rows[0].count);
  await fan.page.getByRole("button", { name: "Keep my membership" }).click();
  await expect(fan.page.getByTestId("club")).toHaveAttribute("data-state", "active", { timeout: 30_000 });
  expect(Number((await db.query("select count(*) from payment_requests where block_id = $1", [blockId])).rows[0].count)).toBe(requestsBefore);
  expect(await gained()).toBe(594_000_000n);
  await fan.page.getByRole("button", { name: "Stop renewing" }).click();
  await expect(fan.page.getByTestId("club")).toHaveAttribute("data-state", "cancelled");
  await db.query("update memberships set current_period_end = now() - interval '1 day' where block_id = $1", [blockId]);
  await fan.page.reload();
  await expect(fan.page.getByTestId("club")).toHaveAttribute("data-state", "lapsed");
  // A former member is told their membership ended, not shown the stranger's join screen (finding 10).
  await expect(fan.page.getByRole("heading", { name: "Your Sticker club membership ended" })).toBeVisible();
  await expect(fan.page.getByTestId("club-lapsed")).toContainText("You were a member for 2 months");
  await expect(fan.page.getByRole("button", { name: "Join again for 3 CKB" })).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-53-club-lapsed.png`, fullPage: true });
  // The creator's count follows: no one has perks now.
  await creator.page.goto("/home");
  await expect(creator.page.getByTestId("home-club-block")).toContainText("0 members");
  // A stranger cannot stop someone else's membership (they have none).
  const other = await person(await browser.newContext(info.project.use), "w", errors);
  expect((await other.page.request.post(`/api/memberships/${blockId}/stop`)).status()).toBe(409);
  // Asking to join twice gives the same payment, at the price it was made for, even after the
  // club's price changed in between.
  const first = (await (await other.page.request.post(`/api/memberships/${blockId}/pay`)).json()) as { id: string; price: string; payAsset: string };
  await db.query(`update blocks set config = jsonb_set(config, '{price}', to_jsonb((((config->>'price')::numeric) * 2)::text)) where id = $1`, [blockId]);
  const again = (await (await other.page.request.post(`/api/memberships/${blockId}/pay`)).json()) as { id: string; price: string; payAsset: string };
  expect(again.id).toBe(first.id);
  expect(again.price).toBe(first.price);
  expect(again.payAsset).toBe("ckb");
  await db.end();
  await stop();
  expect(errors).toEqual([]);
});
