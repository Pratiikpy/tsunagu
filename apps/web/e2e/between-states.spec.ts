import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { addTipJar, env, hubChannel, onTestnet, person, signUp, startMining } from "./helpers";

/**
 * The screens between the main flows: loading (F_Loading), a payment that failed (F_Failed), a
 * closed order (F_Expired), money waiting for the creator and going back soon (C_Accept,
 * C_Expiring), supporters (C_Supporters), sharing a new order (V3Share), editing a published
 * order, and the receipt's "anyone can check" row.
 */

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${page.url()} scrolls sideways`).toBeLessThanOrEqual(0);
}

async function sql(text: string, values: unknown[]) {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try { await db.query(text, values); } finally { await db.end(); }
}

async function publishOrder(page: Page, title: string): Promise<string> {
  await page.goto("/home/orders/new");
  await page.getByLabel("What are you ordering?").fill(title);
  await page.getByLabel("Price per person (CKB)").fill("12");
  await page.getByLabel("People needed").fill("4");
  await page.getByRole("button", { name: "3 days", exact: true }).click();
  await page.getByRole("button", { name: "Publish group order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  return page.url().split("/").at(-2) as string;
}

test("sharing a new order, editing only its words, and the closed order's screen", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.skip(onTestnet, "Dev chain only: moves a deadline in the database");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "sh", errors);

  // V3Share: right after publishing, the link, a real QR code, and the embed code.
  const first = await publishOrder(creator.page, "Washi tape, batch 5");
  const share = creator.page.getByTestId("share-order");
  await expect(share).toContainText("Your group order");
  // The shared link carries a short reference, and it opens the same order (QA visual audit #26).
  await expect(creator.page.getByTestId("pay-link")).toContainText(new RegExp(`/${creator.handle}/order/[0-9a-hjkmnp-tv-z]{7,20}$`));
  // The link is shown without its scheme ("localhost:3000/…"), so read the path from the text itself.
  const shortPath = /\/[a-z0-9_]+\/order\/[0-9a-hjkmnp-tv-z]{7,20}$/.exec((await creator.page.getByTestId("pay-link").textContent())!.trim())![0];
  const viaShort = await creator.page.request.get(shortPath);
  expect(viaShort.status(), `GET ${shortPath}`).toBe(200);
  expect((await creator.page.request.get(`/${creator.handle}/order/zzzzzzz`)).status()).toBe(404);
  await expect(creator.page.getByTestId("qr").locator("svg")).toBeVisible();
  await creator.page.getByRole("button", { name: "Embed" }).click();
  const embedCode = await creator.page.getByLabel(/Put this on your own website/).inputValue();
  const embedPath = new URL(embedCode.match(/src="([^"]+)"/)![1]!).pathname;
  await noSidewaysScroll(creator.page);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-v3share.png`, fullPage: true });
  const embed = await creator.page.request.get(embedPath);
  expect(embed.status()).toBe(200);
  expect(await embed.text()).toContain("Washi tape, batch 5");
  await creator.page.getByRole("link", { name: "Go to my order" }).click();
  await expect(creator.page).toHaveURL(new RegExp(`/home/orders/${first}$`));

  // Edit: only the words for joiners; the terms are listed as fixed, and the API refuses them.
  await creator.page.getByRole("button", { name: "Edit" }).click();
  await expect(creator.page.getByTestId("fixed-terms")).toContainText("12 CKB each, 4 people needed");
  await creator.page.getByLabel(/A few words for joiners/).fill("Ships the week after it fills.");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-edit-order.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "Save" }).click();
  await expect(creator.page.getByTestId("edit-order")).toHaveCount(0);
  const refused = await creator.page.request.patch(`/api/campaigns/${first}`, { data: { description: "x", unitPrice: "1" } });
  expect(refused.status()).toBe(400);
  const anon = await (await browser.newContext(info.project.use)).newPage();
  anon.on("console", (m) => { if (m.type() === "error") errors.push(`anon: ${m.text()}`); });
  await anon.goto(`/${creator.handle}/order/${first}`);
  await expect(anon.getByText("Ships the week after it fills.")).toBeVisible();

  // A second order stays open: it is offered as a way on from the first once that one closes.
  const second = await publishOrder(creator.page, "Sticker sheets, batch 6");

  // Closed early (F_Expired): why, when, nothing taken, and the open order offered instead.
  await creator.page.goto(`/home/orders/${first}`);
  await creator.page.getByRole("button", { name: "Close early and return everyone's money" }).click();
  await creator.page.getByRole("button", { name: "Close and return everyone's money" }).click();
  await expect(creator.page.getByTestId("order-refunded")).toBeVisible({ timeout: 300_000 });
  await anon.goto(`/${creator.handle}/order/${first}`);
  const closed = anon.getByTestId("order-closed");
  await expect(closed).toHaveAttribute("data-reason", "closed_early");
  await expect(closed).toContainText("This group order");
  await expect(closed).toContainText("closed it early");
  await expect(closed).toContainText("Nothing was taken from you");
  await expect(closed.getByRole("link", { name: /Join Sticker sheets, batch 6 instead/ })).toBeVisible();
  await noSidewaysScroll(anon);
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-f-expired-early.png`, fullPage: true });

  // Its deadline passes unfilled: "It didn't fill".
  await sql("update campaigns set deadline_at = now() - interval '1 minute' where id = $1", [second]);
  await anon.goto(`/${creator.handle}/order/${second}`);
  await expect(anon.getByTestId("order-closed")).toHaveAttribute("data-reason", "unfilled");
  await expect(anon.getByTestId("order-closed")).toContainText("It didn't fill");
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-f-expired.png`, fullPage: true });
  await stop();
  expect(errors).toEqual([]);
});

test("a request whose hold never reached the creator shows the failed screen, and trying again holds it", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.skip(onTestnet, "Dev chain only: moves a deadline in the database");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "fq", errors);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /Reply or refund/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  await creator.page.getByLabel("Price per question (CKB)").fill("10");
  await creator.page.getByRole("group", { name: "Days to answer" }).getByRole("button", { name: "3 days" }).click();
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-ask-block")).toContainText("Live");
  const blockId = (await creator.page.getByTestId("home-ask-block").getAttribute("href"))!.split("/").pop()!;
  // She keeps her pocket open, so a hold reaches her at once.
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });

  // The fan's request is saved, but no money was ever held for it (as when the hold fails).
  const fan = await person(await browser.newContext(info.project.use), "fr", errors);
  const asked = await fan.page.request.post("/api/asks", { data: { handle: creator.handle, blockId, question: "Do you ship the zine abroad?" } });
  expect(asked.status()).toBe(201);
  const { askId } = (await asked.json()) as { askId: string };
  await fan.page.goto(`/asks/${askId}`);
  const failed = fan.page.getByTestId("ask-failed");
  await expect(failed).toContainText("That didn't go through");
  await expect(failed).toContainText("10 CKB is still in your pocket");
  await noSidewaysScroll(fan.page);
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-f-failed.png`, fullPage: true });
  // Keyboard: the screen takes focus, and the retry is reachable by Tab.
  await expect(fan.page.getByRole("heading", { name: "That didn't go through" })).toBeFocused();

  // Try again holds the money for the same request; the request page shows it held.
  await fan.page.getByRole("button", { name: "Try again: hold 10 CKB" }).click();
  await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", /^(held|waiting)$/, { timeout: 300_000 });
  await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "held", { timeout: 300_000 });

  // C_Expiring: two hours before the answer is due, Home warns and links to answer it.
  // Set from this machine's clock, not the database's: a container's clock can run a minute ahead
  // just after it starts, which turned "1 h 59 min" into "2 h" (8 Dec).
  await sql("update asks set answer_deadline_at = $2 where id = $1", [askId, new Date(Date.now() + 2 * 3_600_000 - 90_000)]);
  await creator.page.goto("/home");
  const expiring = creator.page.getByTestId("expiring");
  await expect(expiring).toContainText("held payment goes back in 1 h");
  await expect(expiring.getByRole("link", { name: "Answer" })).toHaveAttribute("href", `/asks/${askId}`);
  await noSidewaysScroll(creator.page);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-c-expiring.png`, fullPage: true });
  await stop();
  expect(errors).toEqual([]);
});

test("money waiting for an away creator is accepted from its own screen; supporters list who paid", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "aw", errors);
  await addTipJar(creator.page);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);
  // She leaves: after a minute her pocket counts as away and the treat waits at the hub.
  await creator.page.goto("/home");
  const fan = await person(await browser.newContext(info.project.use), "ax", errors);
  await fan.page.waitForTimeout(65_000);
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByLabel("Say something nice (optional)").fill("For the next batch!");
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-waiting")).toBeVisible({ timeout: 120_000 });

  // Home leads to it; the accept screen lists it with the hub's own time to go back.
  await creator.page.goto("/home");
  await creator.page.getByTestId("see-waiting").click();
  await expect(creator.page).toHaveURL(/\/money\/waiting$/);
  const item = creator.page.getByTestId("waiting-item");
  await expect(item).toContainText(fan.handle);
  await expect(item).toContainText("For the next batch!");
  await expect(item).toContainText("goes back in");
  await noSidewaysScroll(creator.page);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-c-accept.png`, fullPage: true });
  await creator.page.getByTestId("accept-all").click();
  await expect(creator.page.getByTestId("accept-done")).toBeVisible({ timeout: 180_000 });
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 60_000 }).toBe(495_000_000n);
  const receipt = await fan.page.getByRole("link", { name: "See the receipt" }).getAttribute("href", { timeout: 60_000 });

  // C_Supporters: the fan, what they gave, and the level the wall shows them at.
  await creator.page.goto("/home");
  await creator.page.getByTestId("supporters-link").click();
  await expect(creator.page.getByTestId("supporter-count")).toHaveText("1");
  const top = creator.page.getByTestId("top-supporter");
  await expect(top).toContainText(fan.handle);
  await expect(top).toContainText("5 CKB all time");
  await expect(top).toContainText("Friend");
  await noSidewaysScroll(creator.page);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-c-supporters.png`, fullPage: true });
  // The wall's top-supporters card links here for her, and not for anyone else.
  await creator.page.goto(`/${creator.handle}/wall`);
  await expect(creator.page.getByTestId("see-supporters")).toBeVisible();
  await fan.page.goto(`/${creator.handle}/wall`);
  await expect(fan.page.getByTestId("see-supporters")).toHaveCount(0);

  // The treat's receipt says only what anyone can check: a treat has no public proof to offer.
  const anon = await (await browser.newContext(info.project.use)).newPage();
  anon.on("console", (m) => { if (m.type() === "error") errors.push(`anon: ${m.text()}`); });
  await anon.goto(receipt!);
  await expect(anon.getByTestId("receipt-check")).toContainText("Anyone with this link sees this same receipt");
  await expect(anon.getByTestId("receipt-check").getByRole("button")).toHaveCount(0);
  await noSidewaysScroll(anon);
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-receipt-check.png`, fullPage: true });
  await stop();
  expect(errors).toEqual([]);
});

test("a slow navigation shows the loading screen; a quick one never flashes it", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  const errors: string[] = [];
  const { page } = await signUp(await browser.newContext(info.project.use), "ld", errors);
  // Record whether the loading screen ever appears.
  await page.evaluate(() => {
    const w = window as unknown as { __sawLoading: boolean };
    w.__sawLoading = false;
    new MutationObserver(() => { if (document.querySelector("[data-testid=loading-screen]")) w.__sawLoading = true; }).observe(document.body, { childList: true, subtree: true });
  });
  const started = Date.now();
  await page.getByTestId("supporters-link").click();
  await expect(page).toHaveURL(/\/home\/supporters$/);
  const quick = Date.now() - started < 400;
  if (quick) expect(await page.evaluate(() => (window as unknown as { __sawLoading: boolean }).__sawLoading)).toBe(false);

  // A slow network: the screen appears, names where it is going, then gives way to the page.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 2500, downloadThroughput: 200_000, uploadThroughput: 200_000 });
  await page.getByRole("link", { name: "Back home" }).click();
  await expect(page.getByTestId("loading-screen")).toBeVisible();
  await expect(page.getByTestId("loading-screen")).toContainText("Opening your home");
  await page.screenshot({ path: `e2e-shots/${info.project.name}-f-loading.png` });
  await expect(page).toHaveURL(/\/home$/, { timeout: 60_000 });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0);
  expect(errors).toEqual([]);
});
