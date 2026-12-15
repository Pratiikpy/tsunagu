import { expect, test, type Page } from "@playwright/test";
import { hubChannel, person, startMining } from "./helpers";

const CKB = 100_000_000n;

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

/** The creator keeps her pocket open so it can accept each fan's hold. */
async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

async function join(page: Page, handle: string, id: string) {
  await page.goto(`/${handle}/order/${id}`);
  await page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
  await expect(page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
}

test("a group order fills with three pockets and settles: the oracle signs, the creator opens every pledge", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_500_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "g", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const id = await startOrder(creator.page, "Washi tape set, batch 2", "20", 3);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-30-order-open.png`, fullPage: true });
  await serve(creator.page);
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);

  const fans = [];
  for (const label of ["h", "i", "j"]) {
    const fan = await person(await browser.newContext(info.project.use), label, errors);
    fans.push({ ...fan, channel: (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))! });
  }
  const fanBefore = await Promise.all(fans.map(async (f) => BigInt((await hubChannel(f.channel))!.remote_balance)));
  await fans[0]!.page.goto(`/${creator.handle}/order/${id}`);
  await fans[0]!.page.screenshot({ path: `e2e-shots/${info.project.name}-31-join.png`, fullPage: true });
  // On a 390 × 844 phone the whole sheet, Hold button included, is on screen without scrolling.
  await fans[0]!.page.setViewportSize({ width: 390, height: 844 });
  const hold = await fans[0]!.page.getByRole("button", { name: /Hold .* CKB and join/ }).boundingBox();
  expect(hold!.y + hold!.height).toBeLessThanOrEqual(844);
  const title = await fans[0]!.page.getByRole("heading", { level: 1 }).boundingBox();
  expect(title!.height).toBeLessThan(80);
  await fans[0]!.page.screenshot({ path: `e2e-shots/${info.project.name}-31b-join-390.png` });
  await fans[0]!.page.setViewportSize(info.project.use.viewport!);
  for (const f of fans) await join(f.page, creator.handle, id);
  await fans[2]!.page.screenshot({ path: `e2e-shots/${info.project.name}-32-held.png`, fullPage: true });
  // Held means held: no money has reached the creator yet.
  expect(BigInt((await hubChannel(creatorChannel))!.remote_balance)).toBe(before);

  // The public page shows it full; the creator confirms and everyone is charged together.
  const anon = await (await browser.newContext(info.project.use)).newPage();
  await anon.goto(`/${creator.handle}`);
  await expect(anon.getByTestId("order-card")).toContainText("3 of 3 joined");
  // Full means full everywhere: the card offers no join, a joiner isn't told to share or "0 to go",
  // and someone opening the order sees it's full with nothing to press.
  await expect(anon.getByTestId("order-card")).toContainText("Full · no places left");
  await expect(anon.getByTestId("order-card")).not.toContainText("Join for");
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-33-page-full.png`, fullPage: true });
  await fans[0]!.page.reload();
  await expect(fans[0]!.page.getByRole("heading", { name: /It's full!/ })).toBeVisible();
  await expect(fans[0]!.page.getByTestId("order-held-line")).toContainText("Full");
  await expect(fans[0]!.page.getByTestId("order-held-line")).not.toContainText("to go");
  await expect(fans[0]!.page.getByRole("button", { name: "Share to fill it faster" })).toHaveCount(0);
  await fans[0]!.page.screenshot({ path: `e2e-shots/${info.project.name}-32b-held-full.png`, fullPage: true });
  const latecomer = await person(await browser.newContext(info.project.use), "k", errors);
  await latecomer.page.goto(`/${creator.handle}/order/${id}`);
  await expect(latecomer.page.getByTestId("order-full")).toContainText("This order is full.");
  await expect(latecomer.page.getByRole("button", { name: /Hold .* and join/ })).toHaveCount(0);
  await latecomer.page.screenshot({ path: `e2e-shots/${info.project.name}-32c-join-full.png`, fullPage: true });
  await creator.page.goto(`/home/orders/${id}`);
  await expect(creator.page.getByTestId("order-filled")).toBeVisible({ timeout: 60_000 });
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-34-filled.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "Confirm and charge everyone" }).click();
  await expect(creator.page.getByTestId("order-done")).toBeVisible({ timeout: 300_000 });
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-35-done.png`, fullPage: true });

  // Source of truth: the hub. The creator gained 3 × 19.8 CKB the moment she settled.
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(3n * 1_980_000_000n);
  // Each fan's side finishes when their pocket next opens and signs the final step (the hub
  // already holds the secret, so the creator is safe meanwhile). Then each paid exactly 20 CKB.
  for (const f of fans) await serve(f.page);
  for (const [i, f] of fans.entries()) {
    await expect.poll(async () => (fanBefore[i] as bigint) - BigInt((await hubChannel(f.channel))!.remote_balance), { timeout: 120_000 }).toBe(20n * CKB);
  }
  await fans[0]!.page.goto(`/${creator.handle}/order/${id}`);
  await expect(fans[0]!.page.getByTestId("order-paid")).toBeVisible({ timeout: 60_000 });
  await fans[0]!.page.screenshot({ path: `e2e-shots/${info.project.name}-36-fan-paid.png`, fullPage: true });

  // Anyone can check the fill proof in their own browser (ADR-5).
  const stranger = await (await browser.newContext(info.project.use)).newPage();
  await stranger.goto(`/${creator.handle}/order/${id}`);
  await stranger.getByText("Check it filled, yourself").click();
  await stranger.getByRole("button", { name: "Check the proof" }).click();
  await expect(stranger.getByTestId("proof-result")).toHaveAttribute("data-ok", "true", { timeout: 60_000 });
  await expect(stranger.getByTestId("proof-result")).toContainText("3 payments held of 3 needed");
  await stranger.screenshot({ path: `e2e-shots/${info.project.name}-37-proof.png`, fullPage: true });
  // A forged signature fails the same check.
  await stranger.route(`**/api/campaigns/${id}/proof`, async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { attestation: { s: string } };
    const last = body.attestation.s.slice(-1);
    body.attestation.s = body.attestation.s.slice(0, -1) + (last === "0" ? "1" : "0");
    await route.fulfill({ response: res, json: body });
  });
  await stranger.reload();
  await stranger.getByText("Check it filled, yourself").click();
  await stranger.getByRole("button", { name: "Check the proof" }).click();
  await expect(stranger.getByTestId("proof-result")).toHaveAttribute("data-ok", "false", { timeout: 60_000 });
  await stop();
  expect(errors).toEqual([]);
});

test("a group order that is closed early gives the held money back by itself", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_500_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "m", errors);
  const id = await startOrder(creator.page, "Postcard bundle", "15", 5);
  await serve(creator.page);
  const fan = await person(await browser.newContext(info.project.use), "n", errors);
  const fanChannel = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const fanBefore = BigInt((await hubChannel(fanChannel))!.remote_balance);
  await join(fan.page, creator.handle, id);
  expect(fanBefore - BigInt((await hubChannel(fanChannel))!.remote_balance)).toBeGreaterThanOrEqual(0n);
  // While it is held, the 15 CKB is not spendable: 385 of the 400.
  await serve(fan.page);
  await expect(fan.page.getByTestId("balance")).toContainText("385 CKB", { timeout: 60_000 });

  await creator.page.goto(`/home/orders/${id}`);
  await creator.page.getByRole("button", { name: "Close early and return everyone's money" }).click();
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-37-close-early.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "Close and return everyone's money" }).click();
  await expect(creator.page.getByTestId("order-refunded")).toBeVisible({ timeout: 300_000 });

  // The fan's money is back, whole, once their pocket signs the last step: the hub shows the
  // fan's side exactly as before.
  await serve(fan.page);
  await expect.poll(async () => BigInt((await hubChannel(fanChannel))!.remote_balance), { timeout: 180_000 }).toBe(fanBefore);
  // The pocket shows the refund once, exactly the hub's 400 (it showed 415 by counting it twice).
  await expect(fan.page.getByTestId("balance")).toContainText("400 CKB", { timeout: 60_000 });
  await fan.page.goto(`/${creator.handle}/order/${id}`);
  await expect(fan.page.getByTestId("order-returned")).toBeVisible({ timeout: 120_000 });
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-38-returned.png`, fullPage: true });

  // QA area A (8 Dec): with the refund done and the hub showing the fan whole, adding money and
  // taking out both said "A payment is still on its way" for minutes, because the refunded payment
  // still sits in the channel's list in a removed state. A removed payment moves nothing.
  const states = ((await hubChannel(fanChannel)) as unknown as { pending_tlcs?: Array<{ status: Record<string, string> }> }).pending_tlcs ?? [];
  info.annotations.push({ type: "hub-tlcs-after-refund", description: JSON.stringify(states.map((t) => t.status)) });
  await fan.page.goto("/pocket/add");
  await fan.page.getByRole("button", { name: "Check my pocket" }).click();
  await expect(fan.page.getByTestId("add-current")).toHaveText("400 CKB", { timeout: 90_000 });
  await expect(fan.page.getByTestId("add-blocked")).toHaveCount(0);
  await fan.page.goto("/pocket/out");
  await fan.page.getByRole("button", { name: "Check my pocket" }).click();
  await expect(fan.page.getByTestId("takeout-amount")).toHaveText("400 CKB", { timeout: 90_000 });
  await expect(fan.page.getByTestId("takeout-blocked")).toHaveCount(0);
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-38b-out-after-refund.png`, fullPage: true });
  await fan.page.getByRole("button", { name: "Take out 400 CKB and close my pocket" }).click();
  await expect(fan.page.getByTestId("takeout-done")).toBeVisible({ timeout: 360_000 });
  await expect.poll(async () => ((await hubChannel(fanChannel)) as unknown as { state: { state_name: string } }).state.state_name, { timeout: 120_000 }).toBe("Closed");
  await stop();
  expect(errors).toEqual([]);
});
