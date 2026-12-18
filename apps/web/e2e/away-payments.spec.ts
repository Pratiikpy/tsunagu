import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { addTipJar, env, hubChannel, onTestnet, person, startMining } from "./helpers";

/**
 * QA area C, findings 1, 2 and 5 (8 Dec).
 *
 * 1. A sale made just after the creator's pocket went, while she still counted as present, was
 *    handed by the hub to her awake runtime with nobody to sign it: in flight, past the hub's own
 *    return deadline, the fan's money locked and the fan's screen on "Confirming…" with no answer.
 * 5. With one treat already waiting for her, the next treat woke her runtime (making its invoice
 *    does), the hub would not put it back to sleep while a delivery was pending, and both treats
 *    went in flight the same way: the second fan saw "Confirming…" for minutes.
 *
 * Now a payment in flight to a pocket that is not open reads as waiting: the fan sees who it waits
 * for and the time it comes back (their own payment's expiry, read from their pocket), the
 * creator can accept it, and when she opens her pocket it lands.
 * 2. A visitor who isn't signed in is shown how to get a pocket instead of a passkey prompt.
 */

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

async function sendTreat(page: Page, handle: string) {
  await page.goto(`/${handle}/treat`);
  await page.getByRole("button", { name: "Send 5 CKB treat" }).click();
}

test("payments to a creator whose pocket just went wait for her, say when they come back, and land when she opens", async ({ browser }, info) => {
  test.skip(onTestnet, "dev chain only: it reads the server's database");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_500_000);
  const errors: string[] = [];
  const stop = startMining();
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const statusOf = async (handle: string) => (await db.query("select pr.status from payment_requests pr join users u on u.id = pr.payee_user_id where u.handle = $1 order by pr.created_at", [handle])).rows.map((r: { status: string }) => r.status);

  const creator = await person(await browser.newContext(info.project.use), "aw", errors);
  await addTipJar(creator.page);
  const channel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const fan = await person(await browser.newContext(info.project.use), "af", errors);
  const before = BigInt((await hubChannel(channel))!.remote_balance);

  // 1. Her pocket goes without a word (as a crash or a dropped network would): the page that
  //    reports it away is cut, so she still counts as present for up to 25 s. The fan buys at once.
  await creator.page.route("**/api/pocket/presence**", (r) => r.abort());
  await creator.page.goto("/home");
  await sendTreat(fan.page, creator.handle);
  const waiting = fan.page.getByTestId("tip-waiting");
  await expect(waiting).toBeVisible({ timeout: 240_000 });
  await expect(waiting).toContainText(`Waiting for ${creator.handle} to collect it`);
  // When it comes back is a real time read from the fan's own payment, never "its time limit".
  await expect(fan.page.locator(".kv", { hasText: "If not accepted by" }).locator("time")).toBeVisible({ timeout: 60_000 });
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-away-inflight-waiting.png`, fullPage: true });
  expect(await statusOf(creator.handle)).toEqual(["waiting"]);

  // She comes back: it lands, and the fan's open page turns Paid.
  await creator.page.unroute("**/api/pocket/presence**");
  await serve(creator.page);
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 300_000 });
  await expect.poll(async () => BigInt((await hubChannel(channel))!.remote_balance) - before, { timeout: 120_000 }).toBe(495_000_000n);

  // 5. She leaves normally now; two treats in a row both show the waiting screen.
  await creator.page.goto("/home");
  await fan.page.waitForTimeout(3_000);
  await sendTreat(fan.page, creator.handle);
  await expect(fan.page.getByTestId("tip-waiting")).toBeVisible({ timeout: 240_000 });
  await sendTreat(fan.page, creator.handle);
  await expect(fan.page.getByTestId("tip-waiting")).toBeVisible({ timeout: 240_000 });
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-away-second-waiting.png`, fullPage: true });
  expect((await statusOf(creator.handle)).slice(1)).toEqual(["waiting", "waiting"]);

  // Both land when she opens her pocket.
  await serve(creator.page);
  await expect.poll(async () => (await statusOf(creator.handle)).slice(1), { timeout: 300_000 }).toEqual(["paid", "paid"]);
  await expect.poll(async () => BigInt((await hubChannel(channel))!.remote_balance) - before, { timeout: 120_000 }).toBe(3n * 495_000_000n);

  await db.end();
  await stop();
  expect(errors).toEqual([]);
});

test("a visitor who isn't signed in is shown how to get a pocket, not a passkey prompt", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "so", errors);
  await addTipJar(creator.page);
  const visitor = await (await browser.newContext(info.project.use)).newPage();
  visitor.on("console", (m) => { if (m.type() === "error") errors.push(`visitor: ${m.text()}`); });
  visitor.on("pageerror", (e) => errors.push(`visitor: ${e.message}`));
  await visitor.goto(`/${creator.handle}/treat`);
  await expect(visitor.getByRole("button", { name: /^Send .* treat$/ })).toHaveCount(0);
  const getOne = visitor.getByRole("link", { name: "Get a pocket to send a treat" });
  await expect(getOne).toBeVisible();
  await visitor.screenshot({ path: `e2e-shots/${info.project.name}-treat-signed-out.png`, fullPage: true });
  await getOne.click();
  // After signing up they come back to this treat (ADR-116).
  await expect(visitor).toHaveURL((u) => u.pathname === "/start" && (u.searchParams.get("next") ?? "").startsWith(`/${creator.handle}/treat`));
  await stop();
  expect(errors).toEqual([]);
});

test("the treat sheet says the creator is away instead of promising seconds", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: the dev funder fills the new pocket");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "ap", errors);
  await addTipJar(creator.page);
  const visitor = await (await browser.newContext(info.project.use)).newPage();

  // Her pocket is open: a treat lands at once, and the sheet says so.
  await expect(creator.page.getByTestId("balance")).toBeVisible();
  await expect(async () => {
    await visitor.goto(`/${creator.handle}/treat`);
    await expect(visitor.getByTestId("treat-speed")).toContainText("in seconds", { timeout: 3_000 });
  }).toPass({ timeout: 60_000 });

  // She leaves Tsunagu: the same sheet now says the treat will wait for her.
  await creator.page.goto("about:blank");
  await expect(async () => {
    await visitor.goto(`/${creator.handle}/treat`);
    await expect(visitor.getByTestId("treat-speed")).toContainText("is away right now", { timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await stop();
  expect(errors).toEqual([]);
});
