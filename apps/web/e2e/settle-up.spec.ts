import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, hubChannel, person, startMining } from "./helpers";

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

/**
 * Settle-up: three friends share two expenses; Tsunagu simplifies the debts; one pays from their
 * pocket, the receiver gets the exact amount owed (the payer covers the network fee), and the
 * payer's balance clears to zero.
 */
test("three friends settle a tab: debts simplify and a real payment clears one exactly", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const you = await person(await browser.newContext(info.project.use), "a", errors);
  const youChannel = (await you.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const ren = await person(await browser.newContext(info.project.use), "b", errors);
  const mika = await person(await browser.newContext(info.project.use), "c", errors);

  await you.page.goto("/settle");
  await you.page.getByLabel("New tab").fill("Osaka trip");
  await you.page.getByRole("button", { name: "Start a tab" }).click();
  await expect(you.page).toHaveURL(/\/settle\/[0-9a-f-]{36}$/);
  const tabUrl = new URL(you.page.url()).pathname;
  const invite = new URL((await you.page.getByTestId("pay-link").textContent())!).pathname;
  for (const friend of [ren, mika]) {
    await friend.page.goto(invite);
    await friend.page.getByRole("button", { name: "Join Osaka trip" }).click();
    await expect(friend.page).toHaveURL(new RegExp(`${tabUrl}$`));
  }

  // You paid 30 CKB for dinner (all three); ren paid 12 CKB for the train (all three).
  await you.page.reload();
  await you.page.getByLabel("What for").fill("Dinner");
  await you.page.getByLabel("Amount (CKB)").fill("30");
  await you.page.getByRole("button", { name: "Add expense" }).click();
  await expect(you.page.getByTestId("expense")).toHaveCount(1);
  await ren.page.reload();
  await ren.page.getByLabel("What for").fill("Train");
  await ren.page.getByLabel("Amount (CKB)").fill("12");
  await ren.page.getByRole("button", { name: "Add expense" }).click();
  await expect(ren.page.getByTestId("expense")).toHaveCount(2);

  // Balances: you +16, ren −2, mika −14. Simplified to two payments (instead of four).
  await you.page.reload();
  await expect(you.page.getByTestId("my-balance")).toContainText("you're owed 16 CKB");
  await expect(you.page.getByTestId("my-balance")).toContainText("2 payments instead of 4");
  await mika.page.reload();
  await expect(mika.page.getByTestId("my-debt")).toContainText("You owe");
  await expect(mika.page.getByTestId("my-debt")).toContainText("14 CKB");
  await mika.page.screenshot({ path: `e2e-shots/${info.project.name}-53-settle-up.png`, fullPage: true });

  // You keep your pocket open to receive; mika pays. You get exactly 14 CKB; mika's tab clears.
  await serve(you.page);
  const before = BigInt((await hubChannel(youChannel))!.remote_balance);
  // The button names exactly what leaves mika's pocket: the 14 CKB plus Tsunagu's 1%, which mika covers.
  await expect(mika.page.getByTestId("settle-breakdown")).toContainText("gets the full 14 CKB. You pay 14.14141414 CKB");
  await mika.page.getByRole("button", { name: /^Pay .* 14 CKB \+ 1% fee$/ }).click();
  await expect(mika.page.locator(".alert, [data-testid='settlement'][data-status='paid']").first()).toBeVisible({ timeout: 300_000 });
  await expect(mika.page.locator(".alert")).toHaveCount(0);
  await expect(mika.page.getByTestId("my-balance")).toHaveAttribute("data-balance", "0", { timeout: 60_000 });
  await expect.poll(async () => BigInt((await hubChannel(youChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(1_400_000_000n);
  // Ren still owes 2; nobody else can pay mika's debt again, and an outsider sees nothing.
  await ren.page.reload();
  await expect(ren.page.getByTestId("my-debt")).toContainText("2 CKB");
  // Two taps at the same moment (or two tabs): one payment is started, the other is refused, so the
  // same debt is never charged twice.
  const db = new pg.Pool({ connectionString: env.DATABASE_URL });
  const youId = (await db.query<{ id: string }>("select id from users where handle = $1", [you.handle])).rows[0]!.id;
  const tab = tabUrl.replace("/settle/", "");
  const both = await Promise.all([1, 2].map(() => ren.page.request.post(`/api/ledgers/${tab}/settle`, { data: { to: youId }, headers: { "idempotency-key": crypto.randomUUID() } })));
  expect(both.map((r) => r.status()).sort()).toEqual([200, 409]);
  expect((await both.find((r) => r.status() === 409)!.json()) as { error: string }).toMatchObject({ error: "Your last payment here is still on its way. Pay again once it lands" });
  const started = await db.query("select s.payment_request_id as id from ledger_settlements s where s.ledger_id = $1 and s.from_user_id = (select id from users where handle = $2)", [tab, ren.handle]);
  expect(started.rows).toHaveLength(1);
  // The one that was started was never sent from ren's pocket (QA area E, finding 3). While it is new
  // it reads as on its way, with the reason Pay waits; once the hub confirms after a minute that
  // nothing left ren's pocket, it is given up: no "paid" line, and Pay is back. (Time moved in the DB.)
  await ren.page.reload();
  await expect(ren.page.locator("[data-testid='settlement'][data-status='paying']")).toHaveCount(1);
  await expect(ren.page.getByTestId("settle-wait")).toBeVisible();
  await ren.page.screenshot({ path: `e2e-shots/${info.project.name}-53b-settle-started.png`, fullPage: true });
  await db.query("update payment_requests set created_at = created_at - interval '2 minutes' where id = $1", [started.rows[0].id]);
  await ren.page.reload();
  await expect(ren.page.locator("[data-testid='settlement'][data-status='paying']")).toHaveCount(0);
  await expect(ren.page.getByTestId("settlement")).toHaveCount(1); // mika's payment only
  await expect(ren.page.getByTestId("settle-wait")).toHaveCount(0);
  await expect(ren.page.getByRole("button", { name: /^Pay .* 2 CKB \+ 1% fee$/ })).toBeEnabled();
  expect((await db.query("select status from payment_requests where id = $1", [started.rows[0].id])).rows[0].status).toBe("failed");
  await ren.page.screenshot({ path: `e2e-shots/${info.project.name}-53c-settle-unsent-cleared.png`, fullPage: true });
  await db.end();
  const outsider = await person(await browser.newContext(info.project.use), "d", errors);
  expect((await outsider.page.request.get(tabUrl)).status()).toBe(404);
  expect((await mika.page.request.post(`/api/ledgers${tabUrl.replace("/settle", "")}/settle`, { data: { to: "nobody" } })).status()).toBe(409);
  await stop();
  expect(errors).toEqual([]);
});
