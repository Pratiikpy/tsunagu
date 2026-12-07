import { expect, test, type Page } from "@playwright/test";
import { hubChannel, person, startMining, onTestnet } from "./helpers";

/**
 * PLAN Phase 3 exit: a 30-joiner order fills and settles, every joiner a real browser pocket.
 * Long (about half an hour), so it runs only with TSUNAGU_SCALE=1.
 */
const JOINERS = 30;
const PRICE_CKB = 5n;

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 300_000 });
}

test("thirty pockets join one order; it fills, the oracle signs, and all thirty are charged exactly", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: thirty pockets; a dev-chain scale test");
  test.skip(info.project.name !== "phone" || process.env.TSUNAGU_SCALE !== "1", "scale run: set TSUNAGU_SCALE=1");
  test.setTimeout(4 * 3_600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "z", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  await creator.page.goto("/home/orders/new");
  await creator.page.getByLabel("What are you ordering?").fill("Sticker sheets, community batch");
  await creator.page.getByLabel("Price per person (CKB)").fill(String(PRICE_CKB));
  await creator.page.getByLabel("People needed").fill(String(JOINERS));
  await creator.page.getByRole("button", { name: "5 days", exact: true }).click();
  await creator.page.getByRole("button", { name: "Publish group order" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  await creator.page.getByRole("link", { name: "Go to my order" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
  const id = creator.page.url().split("/").pop() as string;
  await serve(creator.page);
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);

  const fans: Array<{ ctx: Awaited<ReturnType<typeof browser.newContext>>; page: Page; channel: string; start: bigint }> = [];
  for (let i = 0; i < JOINERS; i++) {
    const ctx = await browser.newContext(info.project.use);
    const fan = await person(ctx, `y${i}x`, errors);
    const channel = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;
    const start = BigInt((await hubChannel(channel))!.remote_balance);
    await fan.page.goto(`/${creator.handle}/order/${id}`);
    await fan.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
    await expect(fan.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
    // The fan leaves the order page. The page stays open on a blank screen: Chrome's virtual
    // authenticator lives with the page's DevTools session, so closing it would lose the passkey.
    await fan.page.goto("about:blank");
    fans.push({ ctx, page: fan.page, channel, start });
    test.info().annotations.push({ type: "joined", description: String(i + 1) });
  }
  // Held means held: nothing reached the creator before she confirmed.
  expect(BigInt((await hubChannel(creatorChannel))!.remote_balance)).toBe(before);

  await creator.page.goto(`/home/orders/${id}`);
  await expect(creator.page.getByTestId("order-count")).toHaveText(`${JOINERS} of ${JOINERS}`, { timeout: 120_000 });
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-42-thirty-full.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "Confirm and charge everyone" }).click();
  await expect(creator.page.getByTestId("order-done")).toContainText("Everyone's charged", { timeout: 1_800_000 });
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-43-thirty-done.png`, fullPage: true });

  // Hub: the creator gained exactly 30 × 4.95 CKB; each fan, once back, paid exactly 5 CKB.
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 300_000 }).toBe(BigInt(JOINERS) * 495_000_000n);
  for (const f of fans) {
    await serve(f.page);
    await expect.poll(async () => f.start - BigInt((await hubChannel(f.channel))!.remote_balance), { timeout: 180_000 }).toBe(PRICE_CKB * 100_000_000n);
    await f.page.goto("about:blank");
  }
  await stop();
  expect(errors).toEqual([]);
});
