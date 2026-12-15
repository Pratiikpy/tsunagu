import { expect, test, type Page } from "@playwright/test";
import { addTipJar, env, hubChannel, onTestnet, startMining } from "./helpers";
import { balanceOf, RUSD, rusdPerson, serve } from "./rusd-helpers";

async function startRusdOrder(page: Page, title: string, price: string, target: number): Promise<string> {
  await page.goto("/home/orders/new");
  await page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
  await page.getByLabel("What are you ordering?").fill(title);
  await page.getByLabel("Price per person (RUSD)").fill(price);
  await page.getByLabel("People needed").fill(String(target));
  await page.getByRole("button", { name: "3 days", exact: true }).click();
  await expect(page.getByTestId("order-total")).toContainText("RUSD");
  await page.getByRole("button", { name: "Publish group order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  await page.getByRole("link", { name: "Go to my order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop() as string;
}

async function join(page: Page, handle: string, id: string, price: string) {
  await page.goto(`/${handle}/order/${id}`);
  await page.getByRole("button", { name: `Hold ${price} and join` }).click();
  await expect(page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
}

test.describe("RUSD beyond tip jars (dev chain)", () => {
  test.skip(onTestnet, "Dev chain only: testnet RUSD is not available yet (faucet)");

  test("a RUSD group order fills and settles; the hub moves exactly the price in RUSD", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_800_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rgc", errors);
    const id = await startRusdOrder(creator.page, "Risograph zine, run 4", "2", 2);
    await expect(creator.page.getByTestId("order-count")).toContainText("0 of 2");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-20-order.png`, fullPage: true });
    await serve(creator.page);
    const creatorBefore = await balanceOf(creator.channel);

    const fans = [await rusdPerson(browser, info, "rgf", errors), await rusdPerson(browser, info, "rgg", errors)];
    const fansBefore = await Promise.all(fans.map((f) => balanceOf(f.channel)));
    await fans[0]!.page.goto(`/${creator.handle}/order/${id}`);
    await expect(fans[0]!.page.getByRole("button", { name: "Hold 2 RUSD and join" })).toBeVisible();
    await fans[0]!.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-21-join.png`, fullPage: true });
    for (const f of fans) await join(f.page, creator.handle, id, "2 RUSD");
    await fans[1]!.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-22-held.png`, fullPage: true });
    // Held means held: nothing has reached the creator's RUSD yet.
    expect(await balanceOf(creator.channel)).toBe(creatorBefore);

    const anon = await (await browser.newContext(info.project.use)).newPage();
    await anon.goto(`/${creator.handle}`);
    await expect(anon.getByTestId("order-card")).toContainText("2 of 2 joined");
    // Full: the card names its price but offers no join.
    await expect(anon.getByTestId("order-card")).toContainText("2 RUSD");
    await expect(anon.getByTestId("order-card")).toContainText("Full · no places left");
    await expect(anon.getByTestId("order-card")).not.toContainText("Join for");
    await creator.page.goto(`/home/orders/${id}`);
    await expect(creator.page.getByTestId("order-filled")).toBeVisible({ timeout: 60_000 });
    await expect(creator.page.getByText("3.96 RUSD").first()).toBeVisible();
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-23-filled.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Confirm and charge everyone" }).click();
    await expect(creator.page.getByTestId("order-done")).toBeVisible({ timeout: 300_000 });
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-24-done.png`, fullPage: true });

    // Source of truth: the hub's RUSD channels. The creator gains 2 × 1.98 RUSD; each fan pays 2.
    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore, { timeout: 120_000 }).toBe(2n * 198_000_000n);
    for (const f of fans) await serve(f.page);
    for (const [i, f] of fans.entries()) {
      await expect.poll(async () => (fansBefore[i] as bigint) - (await balanceOf(f.channel)), { timeout: 120_000 }).toBe(2n * RUSD);
    }
    await fans[0]!.page.goto(`/${creator.handle}/order/${id}`);
    await expect(fans[0]!.page.getByTestId("order-paid")).toBeVisible({ timeout: 60_000 });
    await expect(fans[0]!.page.locator(".card").filter({ hasText: "joined" })).toContainText("2 of 2 joined");
    await expect(fans[0]!.page.locator(".breakdown")).toContainText("1 × 2 RUSD");
    await expect(fans[0]!.page.locator(".breakdown")).not.toContainText("CKB");
    await fans[0]!.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-25-fan-paid.png`, fullPage: true });
    await stop();
    expect(errors).toEqual([]);
  });

  test("a RUSD group order closed early gives every RUSD back", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_500_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rcc", errors);
    const id = await startRusdOrder(creator.page, "Linocut prints", "3", 3);
    await serve(creator.page);
    const fan = await rusdPerson(browser, info, "rcf", errors);
    const fanBefore = await balanceOf(fan.channel);
    await join(fan.page, creator.handle, id, "3 RUSD");
    await serve(fan.page);
    await expect(fan.page.getByTestId("held-link")).toContainText("Held 3 RUSD in 1 thing");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-26-held-list.png`, fullPage: true });

    await creator.page.goto(`/home/orders/${id}`);
    await creator.page.getByRole("button", { name: "Close early and return everyone's money" }).click();
    await expect(creator.page.getByTestId("close-early")).toContainText("gets 3 RUSD back");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-27-close.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Close and return everyone's money" }).click();
    await expect.poll(async () => (await (await creator.page.request.get(`/api/campaigns/${id}`)).json()).status, { timeout: 180_000 }).toBe("refunded");
    await fan.page.goto(`/${creator.handle}/order/${id}`);
    await expect(fan.page.getByTestId("order-returned")).toBeVisible({ timeout: 60_000 });
    await expect(fan.page.getByRole("heading", { level: 1 })).toContainText("so your 3 RUSD is back");
    await expect(fan.page.getByText("3 RUSD back in your pocket")).toBeVisible();
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-28-returned.png`, fullPage: true });
    // Source of truth: the fan's RUSD on the hub is whole again.
    await serve(fan.page);
    await expect.poll(async () => balanceOf(fan.channel), { timeout: 180_000 }).toBe(fanBefore);
    await expect(fan.page.getByTestId("held-link")).toHaveCount(0);
    await stop();
    expect(errors).toEqual([]);
  });

  test("a RUSD shop sale: the buyer pays in RUSD, the creator gets it less 1%", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_200_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rsc", errors);
    await creator.page.goto("/home/add");
    await creator.page.getByRole("button", { name: /^Shop item/ }).click();
    await creator.page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await creator.page.getByLabel("Item name").fill("Enamel pin, RUSD edition");
    await creator.page.getByLabel("Price (RUSD)").fill("4");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-29-shop-editor.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
    await expect(creator.page).toHaveURL(/\/home$/, { timeout: 30_000 });
    await serve(creator.page);
    const creatorBefore = await balanceOf(creator.channel);

    const fan = await rusdPerson(browser, info, "rsf", errors);
    const fanBefore = await balanceOf(fan.channel);
    await fan.page.goto(`/${creator.handle}`);
    await expect(fan.page.getByTestId("shop-block")).toContainText("4 RUSD");
    await fan.page.getByTestId("shop-block").click();
    await expect(fan.page.getByTestId("shop-total")).toHaveText("4 RUSD");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-30-checkout.png`, fullPage: true });
    await fan.page.getByRole("button", { name: "Pay 4 RUSD" }).click();
    await expect(fan.page).toHaveURL(/\/shop-orders\//, { timeout: 240_000 });
    await expect(fan.page.getByText(/4 RUSD/).first()).toBeVisible({ timeout: 120_000 });
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-31-order.png`, fullPage: true });

    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore, { timeout: 120_000 }).toBe(396_000_000n);
    await expect.poll(async () => fanBefore - (await balanceOf(fan.channel)), { timeout: 120_000 }).toBe(4n * RUSD);
    await stop();
    expect(errors).toEqual([]);
  });
  test("a RUSD split: the collaborator's share is sent in RUSD, less 1%, from the owner's RUSD", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_500_000);
    const errors: string[] = [];
    const stop = startMining();
    const yui = await rusdPerson(browser, info, "rpy", errors);
    const owner = await rusdPerson(browser, info, "rpo", errors);
    await addTipJar(owner.page, async (p) => { await p.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click(); });
    await owner.page.goto("/home");
    await owner.page.getByTestId("split-link").click();
    await owner.page.getByLabel("Collaborator's Tsunagu name (1)").fill(yui.handle);
    await owner.page.getByRole("checkbox").first().check();
    await owner.page.getByLabel("Their share (1)").fill("30");
    await owner.page.getByRole("button", { name: "Save split" }).click();
    await expect(owner.page.getByTestId("split-saved")).toBeVisible();
    // Both pockets stay open: the owner's receives the tip and sends the share; yui's receives it.
    await serve(owner.page);
    await serve(yui.page);
    const ownerStart = await balanceOf(owner.channel);
    const yuiStart = await balanceOf(yui.channel);

    const fan = await rusdPerson(browser, info, "rpf", errors);
    await fan.page.goto(`/${owner.handle}/treat`);
    await fan.page.getByRole("button", { name: /^5 RUSD(\s|$)/ }).click();
    await fan.page.getByRole("button", { name: "Send 5 RUSD treat" }).click();
    await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 240_000 });

    // The tip lands as 4.95 RUSD; 30% of it, 1.485 RUSD, goes to yui from the owner's RUSD channel.
    // yui receives 1.485 less 1% = 1.47015 RUSD; the owner keeps 4.95 − 1.485 = 3.465 RUSD.
    await expect.poll(async () => (await balanceOf(yui.channel)) - yuiStart, { timeout: 240_000 }).toBe(147_015_000n);
    await expect.poll(async () => (await balanceOf(owner.channel)) - ownerStart, { timeout: 120_000 }).toBe(346_500_000n);
    await expect(owner.page.getByTestId("duty-note")).toHaveCount(0);
    const receipt = (await fan.page.getByRole("link", { name: "See the receipt" }).getAttribute("href"))!;
    const anon = await (await browser.newContext(info.project.use)).newPage();
    await anon.goto(receipt);
    await expect.poll(async () => { await anon.reload(); return anon.getByTestId("receipt-share").getAttribute("data-status"); }, { timeout: 90_000 }).toBe("paid");
    await expect(anon.getByTestId("receipt-share")).toContainText("1.485 RUSD");
    await anon.screenshot({ path: `e2e-shots/${info.project.name}-rusd-32-split-receipt.png`, fullPage: true });
    await stop();
    expect(errors).toEqual([]);
  });
  test("the hub funds one RUSD channel per pocket, and never one below 1 RUSD", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(900_000);
    const errors: string[] = [];
    const stop = startMining();
    const p = await rusdPerson(browser, info, "rto", errors, "10 RUSD");
    const token = JSON.parse(env.RUSD_TYPE_SCRIPT!) as unknown;
    const open = (amount: bigint) => p.page.request.post("/api/hub/tenant", {
      data: { method: "open_channel_with_external_funding", params: [{ funding_udt_type_script: token, funding_amount: `0x${amount.toString(16)}` }] },
    });
    // A second RUSD channel for a pocket that already has one: refused before the hub sees it.
    const second = await open(5n * RUSD);
    expect(second.status()).toBe(409);
    expect(((await second.json()) as { error: string }).error).toContain("already holds RUSD");
    // Below the minimum: refused too, whatever else the pocket has.
    const tiny = await open(1_000n);
    expect(tiny.status()).toBe(409);
    expect(((await tiny.json()) as { error: string }).error).toBe("Add at least 1 RUSD.");
    // The pocket's one RUSD channel is untouched.
    expect(((await hubChannel(p.channel)) as unknown as { state: { state_name: string } }).state.state_name).toBe("ChannelReady");
    await stop();
    expect(errors).toEqual([]);
  });
});
