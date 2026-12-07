import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, hubChannel, person, startMining, onTestnet } from "./helpers";

async function startOrder(page: Page, title: string, price: string, target: number): Promise<string> {
  await page.goto("/home/orders/new");
  await page.getByLabel("What are you ordering?").fill(title);
  await page.getByLabel("Price per person (CKB)").fill(price);
  await page.getByLabel("People needed").fill(String(target));
  await page.getByRole("button", { name: "3 days", exact: true }).click();
  await page.getByRole("button", { name: "Publish group order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  await page.getByRole("link", { name: "Go to my order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop() as string;
}

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

test("when the deadline passes unfilled, the creator's pocket gives the money back on its next open", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "d", errors);
  const id = await startOrder(creator.page, "Enamel pins", "12", 4);
  await serve(creator.page);
  const fan = await person(await browser.newContext(info.project.use), "e", errors);
  const fanChannel = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const fanBefore = BigInt((await hubChannel(fanChannel))!.remote_balance);
  await fan.page.goto(`/${creator.handle}/order/${id}`);
  await fan.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
  await expect(fan.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
  // The fan's pocket lists it under Held for you.
  await serve(fan.page);
  await expect(fan.page.getByTestId("held-link")).toContainText("Held 12 CKB in 1 thing");
  await fan.page.getByTestId("held-link").click();
  await expect(fan.page.getByTestId("held-item")).toContainText("Enamel pins");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-40-held-list.png`, fullPage: true });

  // Time passes: the order's deadline is now behind us (the only way to skip three days in a test).
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  await db.query("update campaigns set deadline_at = now() - interval '1 minute' where id = $1", [id]);
  await db.end();
  // The creator closes the app, then opens it again: her pocket's duties cancel the hold.
  await creator.page.goto("/home");
  await serve(creator.page);
  await expect.poll(async () => (await (await creator.page.request.get(`/api/campaigns/${id}`)).json()).status, { timeout: 180_000 }).toBe("refunded");
  await fan.page.goto(`/${creator.handle}/order/${id}`);
  await expect(fan.page.getByTestId("order-returned")).toBeVisible({ timeout: 60_000 });
  await serve(fan.page);
  await expect.poll(async () => BigInt((await hubChannel(fanChannel))!.remote_balance), { timeout: 180_000 }).toBe(fanBefore);
  await expect(fan.page.getByTestId("held-link")).toHaveCount(0);
  await stop();
  expect(errors).toEqual([]);
});

test("a full order takes no one else: two fans racing for the last place get one place between them", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "fo", errors);
  const id = await startOrder(creator.page, "Linocut prints", "8", 2);
  await serve(creator.page);
  const first = await person(await browser.newContext(info.project.use), "fp", errors);
  await first.page.goto(`/${creator.handle}/order/${id}`);
  await first.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
  await expect(first.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });

  // One place left; two fans press Hold at the same moment. The place is counted under the order's
  // lock, so exactly one holds money and the other is told, with nothing taken.
  const racers = [await person(await browser.newContext(info.project.use), "fq", errors), await person(await browser.newContext(info.project.use), "fr", errors)];
  for (const r of racers) await r.page.goto(`/${creator.handle}/order/${id}`);
  await Promise.all(racers.map((r) => r.page.getByRole("button", { name: /Hold .* CKB and join/ }).click()));
  // The page's own message box (Next's route announcer is also a role="alert", always empty).
  const outcome = async (p: Page) => {
    const refusal = p.locator(".alert[role='alert']");
    await expect(p.getByTestId("order-held").or(refusal)).toBeVisible({ timeout: 300_000 });
    return (await p.getByTestId("order-held").count()) > 0 ? "held" : ((await refusal.textContent()) ?? "");
  };
  const results = await Promise.all(racers.map((r) => outcome(r.page)));
  expect(results.filter((r) => r === "held"), JSON.stringify(results)).toHaveLength(1);
  expect(results.find((r) => r !== "held")).toMatch(/Every place in this order is taken right now|This order is full/);
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const live = await db.query("select count(*)::int as n from campaign_participants p join payment_requests r on r.id = p.payment_request_id where p.campaign_id = $1 and r.status in ('open', 'waiting', 'held')", [id]);
  expect(live.rows[0].n).toBe(2);
  await db.end();

  // Once it reads full, a newcomer is told on the page and the server refuses a join outright.
  await expect.poll(async () => (await (await creator.page.request.get(`/api/campaigns/${id}`)).json()).status, { timeout: 120_000 }).toBe("filled");
  const late = await person(await browser.newContext(info.project.use), "fs", errors);
  await late.page.goto(`/${creator.handle}/order/${id}`);
  await expect(late.page.getByTestId("order-full")).toContainText("This order is full");
  await expect(late.page.getByRole("button", { name: /Hold .* CKB and join/ })).toHaveCount(0);
  await late.page.screenshot({ path: `e2e-shots/${info.project.name}-42-order-full.png`, fullPage: true });
  const refused = await late.page.request.post(`/api/campaigns/${id}/join`, { data: {}, headers: { "idempotency-key": crypto.randomUUID() } });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toMatchObject({ error: "This order is full. Nothing was taken from you." });
  await stop();
  // The browser logs the loser's refused join (409) as a failed load; nothing else may appear.
  const refusals = errors.filter((e) => /^f[qr]: Failed to load resource: .*409/.test(e));
  expect(refusals.length).toBeLessThanOrEqual(1);
  expect(errors.filter((e) => !refusals.includes(e))).toEqual([]);
});

test("a fan whose pledge does not open is refunded with a proof; the others are charged (partial)", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: joins with a pledge that will not open, a dev-chain test hook");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "o", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const id = await startOrder(creator.page, "Risograph zine", "10", 3);
  await serve(creator.page);
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);
  const fans = [];
  for (const label of ["p", "r", "s"]) fans.push(await person(await browser.newContext(info.project.use), label, errors));
  for (const [i, f] of fans.entries()) {
    await f.page.goto(`/${creator.handle}/order/${id}`);
    if (i === 2) await f.page.evaluate(() => (window as unknown as { __tsunaguJoinDishonestly: () => Promise<void> }).__tsunaguJoinDishonestly());
    else await f.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
    await expect(f.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
  }
  await creator.page.goto(`/home/orders/${id}`);
  await creator.page.getByRole("button", { name: "Confirm and charge everyone" }).click();
  await expect(creator.page.getByTestId("order-done")).toContainText("Charged, with some returned", { timeout: 300_000 });
  await expect(creator.page.getByText("pledge didn't open, refunded")).toBeVisible();
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-41-partial.png`, fullPage: true });
  // Two honest fans paid; the creator got exactly two shares. The blamed fan was not charged.
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(2n * 990_000_000n);
  await fans[2]!.page.goto(`/${creator.handle}/order/${id}`);
  await expect(fans[2]!.page.getByTestId("order-returned")).toBeVisible({ timeout: 60_000 });
  await stop();
  expect(errors).toEqual([]);
});
