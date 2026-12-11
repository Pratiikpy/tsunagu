import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, person, startMining } from "./helpers";

/**
 * Group-order organizer tools (ADR-192) and clubs made real (ADR-195), driven by every party in
 * its own browser: quantities, choices and the organizer's question; letting one joiner go; marking
 * sent and confirming receipt; the joiners' sheet; the public track record; members-only posts, the
 * member list, and a refunded month ending the membership. Refunds of a shop order (ADR-190).
 */

async function openPocket(page: Page) {
  await page.goto("/pocket");
  const open = page.getByRole("button", { name: "Open my pocket" });
  if (await open.isVisible().catch(() => false)) await open.click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

async function query<T>(sql: string, params: unknown[]): Promise<T[]> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try { return (await db.query(sql, params)).rows as T[]; } finally { await db.end(); }
}

test("an organizer's group order: places, choices, answers, letting one go, sent and received, the sheet and her record", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain: four pockets");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_500_000);
  const errors: string[] = [];
  const stopMining = startMining();
  const ctx = async () => browser.newContext(info.project.use);
  const creator = await person(await ctx(), "og", errors);
  const ana = await person(await ctx(), "oa", errors);
  const ben = await person(await ctx(), "ob", errors);
  const cai = await person(await ctx(), "oc", errors);

  // She asks for a size and an address, and lets one person take up to two.
  await creator.page.goto("/home/orders/new");
  await creator.page.getByLabel("What are you ordering?").fill("Club tees");
  await creator.page.getByLabel("Price per person (CKB)").fill("5");
  await creator.page.getByLabel("People needed").fill("4");
  await creator.page.getByTestId("join-options").fill("S, M");
  await creator.page.getByTestId("join-prompt").fill("Where should I send it?");
  await creator.page.getByTestId("join-max").selectOption("2");
  await creator.page.getByRole("button", { name: "3 days", exact: true }).click();
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-org-new.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "Publish group order" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  const id = /orders\/([0-9a-f-]{36})/.exec(creator.page.url())![1]!;
  await openPocket(creator.page);

  // The join screen says what the hold promises and what it doesn't, before anyone commits.
  const join = async (fan: { page: Page }, quantity: number, size: string, address: string) => {
    await fan.page.goto(`/${creator.handle}/order/${id}`);
    await expect(fan.page.getByTestId("hold-covers")).toContainText("doesn't promise delivery");
    await expect(fan.page.getByTestId("hold-covers")).toContainText("can't leave on your own");
    // Asked first: no pocket unlock before the questions are answered.
    if (quantity === 2) {
      await fan.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
      await expect(fan.page.getByRole("alert").filter({ hasText: "Pick a size" })).toBeVisible();
      await fan.page.getByRole("button", { name: "One more" }).click();
      await expect(fan.page.getByTestId("join-quantity")).toHaveText("2");
      await expect(fan.page.getByTestId("join-total")).toContainText("2 × 5 CKB = 10 CKB");
    }
    await fan.page.getByRole("button", { name: size, exact: true }).click();
    await fan.page.getByTestId("join-contact").fill(address);
    await fan.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
    await expect(fan.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
  };
  await join(ana, 2, "M", "Ana, 1 Cherry Lane, Kyoto");
  await join(cai, 1, "S", "Cai, 9 Pine Rd");

  // The organizer lets Cai go while it fills: Cai's place is free again.
  await creator.page.goto(`/home/orders/${id}`);
  await expect(creator.page.getByTestId("organizer-joiner")).toHaveCount(2);
  await expect(creator.page.getByTestId("organizer-tools")).toContainText(`${ana.handle} × 2 · M`);
  await expect(creator.page.getByTestId("organizer-tools")).toContainText("1 Cherry Lane");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-org-tools-open.png`, fullPage: true });
  await creator.page.getByTestId("organizer-joiner").filter({ hasText: cai.handle }).getByTestId("release-joiner").click();
  await expect.poll(async () => (await query<{ status: string }>(
    `select p.status from campaign_participants p join users u on u.id = p.payer_user_id where p.campaign_id = $1 and u.handle = $2`, [id, cai.handle]))[0]?.status, { timeout: 180_000 }).toBe("refunded");

  // Ben takes the last two places; it fills (2 + 2 = 4 places) and she charges everyone.
  await openPocket(creator.page);
  await join(ben, 2, "S", "Ben, 3 Oak St");
  await creator.page.goto(`/home/orders/${id}`);
  await expect.poll(async () => { await creator.page.reload(); return creator.page.getByTestId("order-filled").isVisible(); }, { timeout: 180_000, intervals: [5_000] }).toBe(true);
  await creator.page.getByRole("button", { name: "Confirm and charge everyone" }).click();
  await expect(creator.page.getByTestId("order-done")).toBeVisible({ timeout: 300_000 });

  // The sheet: one row per joiner, with quantity, choice and answer.
  const csv = await (await creator.page.request.get(`/api/campaigns/${id}/joiners`)).text();
  expect(csv).toContain('"2","M","Ana, 1 Cherry Lane, Kyoto"');
  expect(csv).toContain("Let go by you");
  // Nobody else can read it.
  expect((await ana.page.request.get(`/api/campaigns/${id}/joiners`)).status()).toBe(404);

  // She marks both sent; Ana confirms hers arrived; it counts on her public record.
  await creator.page.reload();
  for (let i = 0; i < 2; i++) await creator.page.getByTestId("ship-joiner").first().click();
  await expect(creator.page.getByTestId("ship-joiner")).toHaveCount(0);
  await ana.page.goto(`/${creator.handle}/order/${id}`);
  await expect(ana.page.getByTestId("join-delivery")).toHaveAttribute("data-state", "sent", { timeout: 60_000 });
  await ana.page.getByTestId("join-received").click();
  await expect(ana.page.getByTestId("join-delivery")).toHaveAttribute("data-state", "received");
  const anon = await (await ctx()).newPage();
  await anon.goto(`/${creator.handle}`);
  await expect(anon.getByTestId("organizer-record")).toContainText("1 order filled. Joiners confirmed 1 of 2 deliveries.");
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-org-record.png`, fullPage: true });

  // Ana hears about it: charged and sent show in her activity (the worker from this branch writes them within a minute; FEATURES_WORKER=1).
  if (process.env.FEATURES_WORKER === "1") await expect.poll(async () => { await ana.page.goto("/activity"); return ana.page.getByTestId("activity-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-kind"))); },
    { timeout: 180_000, intervals: [10_000] }).toEqual(expect.arrayContaining(["order.charged", "order.shipped"]));
  await ana.page.goto("/purchases");
  await expect(ana.page.getByTestId("purchases-holds").getByTestId("purchase").first()).toHaveAttribute("data-state", "Paid");
  await stopMining();
  expect(errors).toEqual([]);
});

test("a club's posts reach members only; she sees her members; a refunded month ends the membership", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain: two pockets and a refund");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stopMining = startMining();
  const creator = await person(await browser.newContext(info.project.use), "cc", errors);
  const fan = await person(await browser.newContext(info.project.use), "cf", errors);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Membership/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const editor = creator.page.url();
  await creator.page.getByLabel("Club name").fill("Sketch club");
  await creator.page.getByLabel("Monthly price (CKB)").fill("3");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await openPocket(creator.page);

  await fan.page.goto(`/${creator.handle}/club`);
  await fan.page.getByRole("button", { name: "Join for 3 CKB" }).click();
  await expect.poll(async () => (await query<{ months: number }>(
    `select m.months_paid as months from memberships m join users u on u.id = m.member_user_id where u.handle = $1`, [fan.handle]))[0]?.months, { timeout: 300_000 }).toBe(1);

  // She posts; the composer says plainly that files can't be attached yet.
  await creator.page.goto(editor);
  await expect(creator.page.getByTestId("club-post-limit")).toContainText("Text and pictures only for now");
  await creator.page.getByTestId("club-post-body").fill("This month's sketch: a fox in the snow.");
  await creator.page.getByTestId("club-post-send").click();
  await expect(creator.page.getByTestId("club-post")).toHaveCount(1);
  await expect(creator.page.getByTestId("club-member")).toHaveCount(1);
  await expect(creator.page.getByTestId("club-member")).toHaveAttribute("data-state", "active");
  // The live club has its own share card (ADR-193).
  await expect(creator.page.getByTestId("pay-link")).toContainText(`/${creator.handle}/club?b=`);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-club-manage.png`, fullPage: true });

  // The member reads it; a stranger sees only that posts exist; the API agrees.
  await fan.page.goto(`/${creator.handle}/club`);
  await expect(fan.page.getByTestId("club-posts")).toContainText("a fox in the snow");
  const stranger = await person(await browser.newContext(info.project.use), "cs", errors);
  await stranger.page.goto(`/${creator.handle}/club`);
  await expect(stranger.page.getByTestId("club-posts-locked")).toContainText("1 members-only post");
  await expect(stranger.page.getByText("a fox in the snow")).toHaveCount(0);
  const blockId = editor.split("/").pop();
  expect((await stranger.page.request.get(`/api/clubs/${blockId}/posts`)).status()).toBe(403);

  // She refunds the month from its receipt: the membership ends, and the posts close to him.
  const [r] = await query<{ slug: string }>(`select r.public_slug as slug from receipts r join payment_requests p on p.id = r.payment_request_id join users u on u.id = p.payer_user_id
    where u.handle = $1 and p.purpose = 'membership'`, [fan.handle]);
  await openPocket(fan.page);
  await creator.page.goto(`/r/${r!.slug}`);
  await creator.page.getByTestId("refund-open").click();
  await creator.page.getByTestId("refund-send").click();
  // Let the pocket finish paying before the page is reloaded.
  await expect(creator.page.getByTestId("refund-state")).toBeVisible({ timeout: 180_000 });
  await expect.poll(async () => { await creator.page.reload(); return creator.page.getByTestId("refund-state").getAttribute("data-state"); }, { timeout: 240_000 }).toBe("paid");
  const [m] = await query<{ status: string }>(`select m.status from memberships m join users u on u.id = m.member_user_id where u.handle = $1`, [fan.handle]);
  expect(m!.status).toBe("cancelled");
  await fan.page.goto(`/${creator.handle}/club`);
  await expect(fan.page.getByTestId("club-posts-locked")).toBeVisible();
  await stopMining();
  expect(errors).toEqual([]);
});

test("a seller refunds a shop order; the buyer's order and list say Refunded, and the unit is back in stock", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain: two pockets and a refund");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stopMining = startMining();
  const creator = await person(await browser.newContext(info.project.use), "sr", errors);
  const fan = await person(await browser.newContext(info.project.use), "sb", errors);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Shop item/ }).click();
  await creator.page.getByLabel("Item name").fill("Last zine");
  await creator.page.getByLabel("Price (CKB)").fill("4");
  await creator.page.getByLabel("In stock").fill("1");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await openPocket(creator.page);
  await fan.page.goto(`/${creator.handle}/shop`);
  await fan.page.getByRole("button", { name: "Pay 4 CKB" }).click();
  await expect(fan.page.getByTestId("shop-order")).toHaveAttribute("data-paid", "paid", { timeout: 300_000 });
  const order = fan.page.url();
  await openPocket(fan.page);

  await creator.page.goto(order);
  await creator.page.getByTestId("refund-open").click();
  await creator.page.getByTestId("refund-reason").fill("Damaged in the post room");
  await creator.page.getByTestId("refund-send").click();
  // Let the pocket finish paying before the page is reloaded.
  await expect(creator.page.getByTestId("refund-state")).toBeVisible({ timeout: 180_000 });
  await expect.poll(async () => { await creator.page.reload(); return creator.page.getByTestId("shop-order").getAttribute("data-paid"); }, { timeout: 240_000 }).toBe("refunded");
  await creator.page.goto("/home/shop-orders");
  await expect(creator.page.getByTestId("order-refunded")).toHaveCount(1);

  await fan.page.goto(order);
  await expect(fan.page.getByTestId("refund-state")).toHaveAttribute("data-state", "paid");
  await expect(fan.page.getByText("Damaged in the post room")).toBeVisible();
  // The one unit is free again: another buyer could pay for it.
  await fan.page.goto(`/${creator.handle}/shop`);
  await expect(fan.page.getByRole("button", { name: "Pay 4 CKB" })).toBeEnabled();
  await stopMining();
  expect(errors).toEqual([]);
});
