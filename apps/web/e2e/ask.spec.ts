import { expect, test } from "@playwright/test";
import { hubChannel, person, startMining } from "./helpers";

/** Reply or refund: a fan's question is held; the creator answers and is paid in the same step. */
test("a question is held, answered, and the creator is paid exactly; no one else can take over the hold", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;

  // The creator adds a reply-or-refund block: 10 CKB a question, 3 days to answer.
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /Reply or refund/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  await creator.page.getByLabel("Price per question (CKB)").fill("10");
  await creator.page.getByRole("group", { name: "Days to answer" }).getByRole("button", { name: "3 days" }).click();
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-ask-block")).toContainText("Live");

  const fan = await person(await browser.newContext(info.project.use), "v", errors);
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("ask-block").click();
  await fan.page.getByLabel("Your question").fill("Which paper do you print the glossy sheets on?");
  await fan.page.getByRole("button", { name: "Hold 10 CKB and ask" }).click();
  // Fail fast: either the question page opens, or the form shows what went wrong.
  await expect(fan.page.getByTestId("ask-thread").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 180_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  const askUrl = new URL(fan.page.url()).pathname;
  // The creator closed her pocket before the question came, so the money waits on its way to her.
  expect(["waiting", "held"]).toContain(await fan.page.getByTestId("ask-thread").getAttribute("data-state"));
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-45-ask-on-its-way.png`, fullPage: true });

  // Someone else can neither read the question nor take over its hold.
  const other = await person(await browser.newContext(info.project.use), "w", errors);
  // Checked through the API client, not the page, so the expected refusals don't log as page errors.
  expect((await other.page.request.get(askUrl)).status()).toBe(404);
  const campaignId = (await fan.page.getByTestId("ask-thread").getAttribute("data-campaign-id"))!;
  const takeover = await other.page.request.post(`/api/campaigns/${campaignId}/join`, { headers: { "idempotency-key": "takeover" }, data: {} });
  expect(takeover.status()).toBe(403);

  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);
  await creator.page.goto("/home");
  await creator.page.getByTestId("home-question").click();
  await creator.page.getByLabel("Your answer").fill("180 gsm pearl sticker paper, from the shop behind Tenjinbashi-suji.");
  // D-5: the answer is saved, then the connection drops before the payment is taken.
  const cut = "**/api/campaigns/*/confirm";
  await creator.page.route(cut, (route) => route.abort("internetdisconnected"), { times: 1 });
  await creator.page.getByRole("button", { name: "Send answer and get paid 9.9 CKB" }).click();
  await expect(creator.page.locator(".alert")).toContainText("couldn't be reached", { timeout: 300_000 });
  await creator.page.unroute(cut);
  errors.splice(0, errors.length, ...errors.filter((e) => !/Failed to load resource/.test(e)));
  // Nothing is paid yet, so the asker can't read the answer: only that it was delivered.
  await fan.page.reload();
  await expect(fan.page.getByTestId("ask-delivered-unpaid")).toBeVisible();
  await expect(fan.page.getByTestId("ask-answer")).toHaveCount(0);
  await expect(fan.page.getByText("180 gsm pearl")).toHaveCount(0);
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-45b-ask-delivered-unpaid.png`, fullPage: true });
  // Reopening the question, the creator finishes getting paid without writing anything again.
  await creator.page.reload();
  await creator.page.getByRole("button", { name: "Finish getting paid 9.9 CKB" }).click();
  await expect(creator.page.getByTestId("ask-paid").or(creator.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
  await expect(creator.page.locator(".alert")).toHaveCount(0);
  // 10 CKB less the 1% fee reaches the creator, exactly.
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(990_000_000n);

  await fan.page.reload();
  await expect(fan.page.getByTestId("ask-answer")).toContainText("180 gsm pearl");
  await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "answered");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-46-ask-answered.png`, fullPage: true });
  await stop();
  expect(errors).toEqual([]);
});
