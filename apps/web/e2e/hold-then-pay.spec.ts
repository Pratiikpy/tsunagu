import { expect, test, type Page } from "@playwright/test";
import { addTipJar, env, hubChannel, person, rpc, startMining } from "./helpers";

/**
 * A fan holds money on a question, pays a treat while it is held, the creator answers (the hold is
 * paid), and the fan pays again and takes everything out. Found 7 Dec: the fan's pocket approved a
 * refund for the held question while only the treat was being paid; once the question was paid,
 * every later payment failed ("balances do not match authorized TLC transitions"), take-out was
 * blocked forever, and the take-out screen counted the held money as spendable.
 */

type HubView = { remote_balance: string; pending_tlcs: Array<{ payment_hash: string; status: Record<string, string> }> };
const hub = async (channel: string) => (await hubChannel(channel)) as unknown as HubView;

/** Open the pocket screen so this pocket signs. */
async function openPocket(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

async function treat(page: Page, handle: string, label: string) {
  await page.goto(`/${handle}/treat`);
  // The button also carries the local-money line under the figure, so match the amount at its start.
  await page.getByRole("group", { name: "Treat amount" }).getByRole("button", { name: new RegExp(`^${label.replace(/[.,]/g, "\\$&")}\\b`) }).click();
  await page.getByRole("button", { name: `Send ${label} treat` }).click();
  await expect(page.getByTestId("tip-paid").or(page.locator(".alert"))).toBeVisible({ timeout: 240_000 });
  await expect(page.locator(".alert")).toHaveCount(0);
}

test("a hold, a payment while it is held, the hold paid, then paying again and taking everything out", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_800_000);
  const errors: string[] = [];
  const stop = startMining();

  const creator = await person(await browser.newContext(info.project.use), "hc", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  await addTipJar(creator.page);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /Reply or refund/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  await creator.page.getByLabel("Price per question (CKB)").fill("10");
  await creator.page.getByRole("group", { name: "Days to answer" }).getByRole("button", { name: "3 days" }).click();
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-ask-block")).toContainText("Live");
  // The creator's pocket stays open, so the question is held for her rather than waiting.
  await openPocket(creator.page);

  const fan = await person(await browser.newContext(info.project.use), "hf", errors);
  const fanChannel = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const fanStart = BigInt((await hub(fanChannel)).remote_balance);
  const creatorStart = BigInt((await hub(creatorChannel)).remote_balance);

  // 1. The fan holds 10 CKB on a question.
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("ask-block").click();
  await fan.page.getByLabel("Your question").fill("Do you ship the zines in rigid mailers?");
  await fan.page.getByRole("button", { name: "Hold 10 CKB and ask" }).click();
  await expect(fan.page.getByTestId("ask-thread").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 180_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "held", { timeout: 120_000 });
  const askUrl = fan.page.url();

  // The held 10 CKB is not spendable: the pocket shows 390, not 400.
  await openPocket(fan.page);
  await expect(fan.page.getByTestId("balance")).toContainText("390 CKB", { timeout: 60_000 });
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-hold-1-held.png`, fullPage: true });

  // 2. While it is held, the fan sends a 5 CKB treat; it reaches the creator.
  await treat(fan.page, creator.handle, "5 CKB");
  await expect.poll(async () => BigInt((await hub(creatorChannel)).remote_balance) - creatorStart, { timeout: 120_000 }).toBe(495_000_000n);

  // 3. The creator answers: the held 10 CKB is paid. The fan's pocket signs its side when it opens.
  await creator.page.goto("/home");
  await creator.page.getByTestId("home-question").click();
  await creator.page.getByLabel("Your answer").fill("Yes, rigid mailers with a card stiffener.");
  await creator.page.getByRole("button", { name: "Send answer and get paid 9.9 CKB" }).click();
  await expect(creator.page.getByTestId("ask-paid").or(creator.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
  await expect(creator.page.locator(".alert")).toHaveCount(0);
  await expect.poll(async () => BigInt((await hub(creatorChannel)).remote_balance) - creatorStart, { timeout: 120_000 }).toBe(495_000_000n + 990_000_000n);
  await openPocket(fan.page);
  // Source of truth: the hub no longer carries anything on the fan's channel.
  await expect.poll(async () => (await hub(fanChannel)).pending_tlcs.length, { timeout: 180_000 }).toBe(0);
  await expect.poll(async () => fanStart - BigInt((await hub(fanChannel)).remote_balance), { timeout: 60_000 }).toBe(1_500_000_000n);
  await expect(fan.page.getByTestId("balance")).toContainText("385 CKB", { timeout: 60_000 });
  await fan.page.goto(askUrl);
  await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "answered");

  // 4. The fan pays again: it goes through.
  await openPocket(creator.page);
  await treat(fan.page, creator.handle, "5 CKB");
  await expect.poll(async () => fanStart - BigInt((await hub(fanChannel)).remote_balance), { timeout: 120_000 }).toBe(2_000_000_000n);

  // 5. And takes everything out: the screen shows exactly what the hub holds for the fan.
  await expect.poll(async () => (await hub(fanChannel)).pending_tlcs.length, { timeout: 120_000 }).toBe(0);
  const truth = BigInt((await hub(fanChannel)).remote_balance);
  expect(truth).toBe(fanStart - 2_000_000_000n);
  await fan.page.goto("/pocket/out");
  await fan.page.getByRole("button", { name: "Check my pocket" }).click();
  await expect(fan.page.getByTestId("takeout-amount")).toHaveText("380 CKB", { timeout: 60_000 });
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-hold-2-takeout.png`, fullPage: true });
  const { walletLockScript } = (await (await fan.page.request.get("/api/dev/funding")).json()) as { walletLockScript: unknown };
  const atWallet = async () => BigInt(((await rpc(env.CKB_RPC_URL!, "get_cells_capacity", [{ script: walletLockScript, script_type: "lock" }])) as { capacity: string }).capacity);
  const walletBefore = await atWallet();
  await fan.page.getByRole("button", { name: "Take out 380 CKB and close my pocket" }).click();
  await expect(fan.page.getByTestId("takeout-done")).toBeVisible({ timeout: 360_000 });
  // The chain: the wallet gets the 380 CKB (plus the channel's set-aside), less the close fee.
  await expect.poll(async () => (await atWallet()) - walletBefore, { timeout: 120_000 }).toBeGreaterThan(37_900_000_000n);
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-hold-3-out.png`, fullPage: true });
  await stop();
  expect(errors).toEqual([]);
});

test("a join whose payment never leaves the pocket is given up: joining again works and the order counts true", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "jc", errors);
  await creator.page.goto("/home/orders/new");
  await creator.page.getByLabel("What are you ordering?").fill("Cyanotype postcards");
  await creator.page.getByLabel("Price per person (CKB)").fill("4");
  await creator.page.getByLabel("People needed").fill("2");
  await creator.page.getByRole("button", { name: "3 days", exact: true }).click();
  await creator.page.getByRole("button", { name: "Publish group order" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  const id = creator.page.url().split("/").slice(-2)[0] as string;
  await openPocket(creator.page);

  const fan = await person(await browser.newContext(info.project.use), "jf", errors);
  const fanChannel = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const fanStart = BigInt((await hub(fanChannel)).remote_balance);
  // The fan's pocket can't send its first try (the request to the hub is dropped on the way).
  let dropped = false;
  await fan.page.route("**/api/hub/tenant", async (route) => {
    if (!dropped && route.request().postData()?.includes("\"send_payment\"")) { dropped = true; await route.abort(); return; }
    await route.continue();
  });
  await fan.page.goto(`/${creator.handle}/order/${id}`);
  await fan.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
  await expect(fan.page.locator(".alert")).toBeVisible({ timeout: 180_000 });
  expect(dropped).toBe(true);
  await fan.page.unroute("**/api/hub/tenant");
  // Nothing left the pocket, and the order does not count the fan.
  expect(BigInt((await hub(fanChannel)).remote_balance)).toBe(fanStart);
  await fan.page.reload();
  await expect(fan.page.getByRole("heading", { name: "That didn't go through" })).toBeVisible();
  await expect(fan.page.getByText("4 CKB is still in your pocket")).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-join-failed.png`, fullPage: true });
  // Joining again works (before: "You're already in this order").
  await fan.page.getByRole("button", { name: "Try again: hold 4 CKB" }).click();
  await expect(fan.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
  await fan.page.reload();
  await expect(fan.page.getByText(/1 of 2/).first()).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-join-again.png`, fullPage: true });
  await stop();
  // The dropped request is the test's own doing; anything else is a real error.
  expect(errors.filter((e) => !e.includes("net::ERR_FAILED") && !e.includes("Failed to fetch"))).toEqual([]);
});
