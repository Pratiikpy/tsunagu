import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, hubChannel, onTestnet, person, startMining } from "./helpers";

async function serve(page: Page) {
  await page.goto("/pocket");
  const open = page.getByRole("button", { name: "Open my pocket" });
  if (await open.isVisible().catch(() => false)) await open.click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

/**
 * Refunding an unlock (ADR-190): the creator sends the fan everything they paid; the fan's channel
 * grows by exactly that; the sale reads refunded on both receipts; and Tsunagu stops giving the fan
 * the file's key and ciphertext, so the unlock page offers it for sale again. The panel says before
 * sending that a copy already saved on the fan's device can't be taken back.
 */
test("a creator refunds an unlock in full; the fan gets every shannon back and loses access here", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain: two pockets and a refund");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "ur", errors);

  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Unlock/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("File fans unlock").setInputFiles({ name: "zine.txt", mimeType: "text/plain", buffer: Buffer.from("a small zine\n".repeat(500)) });
  await creator.page.getByLabel("Title").fill("Spring zine");
  await creator.page.getByLabel("Price (CKB)").fill("3");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-unlock-block")).toContainText("Live", { timeout: 180_000 });
  await serve(creator.page);

  const fan = await person(await browser.newContext(info.project.use), "us", errors);
  const fanChannel = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("unlock-block").click();
  await expect(fan.page).toHaveURL(/\/unlock\?b=/);
  const unlockUrl = fan.page.url();
  const blockId = new URL(unlockUrl).searchParams.get("b")!;
  await fan.page.getByRole("button", { name: "Unlock for 3 CKB" }).click();
  await expect(fan.page.getByTestId("unlock-opened").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);

  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const saleRow = async () => (await db.query(`select r.id, r.asset_amount, r.platform_fee, rc.public_slug, b.config->>'assetId' as asset_id
      from payment_requests r join receipts rc on rc.payment_request_id = r.id join blocks b on b.id = r.block_id
      where r.block_id = $1 and r.purpose = 'unlock' and r.status = 'paid'`, [blockId])).rows[0] as { id: string; asset_amount: string; platform_fee: string; public_slug: string; asset_id: string } | undefined;
  // The record catches up with the hub in the background after the file opens.
  await expect.poll(async () => Boolean(await saleRow()), { timeout: 120_000 }).toBe(true);
  const sale = (await saleRow())!;
  const paid = BigInt(sale.asset_amount) + BigInt(sale.platform_fee);
  expect(paid).toBe(300_000_000n);

  // The fan's pocket stays open so the refund can land; the creator refunds from the receipt.
  await serve(fan.page);
  const before = BigInt((await hubChannel(fanChannel))!.remote_balance);
  await creator.page.goto(`/r/${sale.public_slug}`);
  await creator.page.getByTestId("refund-open").click();
  await expect(creator.page.getByTestId("refund-breakdown")).toContainText("gets back everything they paid: 3 CKB");
  await expect(creator.page.getByTestId("refund-access")).toContainText("can't be taken back");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-x8-unlock-refund-panel.png`, fullPage: true });
  await creator.page.getByTestId("refund-send").click();
  // Let her pocket finish paying before the page is reloaded.
  await expect(creator.page.getByTestId("refund-state")).toBeVisible({ timeout: 180_000 });
  await expect.poll(async () => { await creator.page.reload(); return creator.page.getByTestId("refund-state").getAttribute("data-state"); }, { timeout: 240_000 }).toBe("paid");
  await expect(creator.page.getByTestId("receipt-refunded")).toBeVisible();

  // Source of truth: the hub credits the fan exactly what they paid; the refund and the sale agree.
  await expect.poll(async () => BigInt((await hubChannel(fanChannel))!.remote_balance) - before, { timeout: 180_000 }).toBe(paid);
  const truth = (await db.query("select f.status, s.status as sale from refunds f join payment_requests s on s.id = f.source_request_id where f.source_request_id = $1", [sale.id])).rows[0];
  expect(truth).toMatchObject({ status: "paid", sale: "refunded" });
  await db.end();

  // The fan's receipt says Refunded; Tsunagu no longer gives them the key or the file.
  await fan.page.goto(`/r/${sale.public_slug}`);
  await expect(fan.page.getByTestId("receipt-refunded")).toBeVisible();
  expect((await fan.page.request.get(`/api/unlocks/${blockId}/key`)).status()).toBe(403);
  expect((await fan.page.request.get(`/api/unlocks/asset/${sale.asset_id}`)).status()).toBe(403);
  // A copy kept in this browser is the device's own; the page itself offers it for sale again.
  await fan.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("tsunagu-unlock:")) localStorage.removeItem(k); });
  await fan.page.goto(unlockUrl);
  await expect(fan.page.getByRole("button", { name: "Unlock for 3 CKB" })).toBeVisible({ timeout: 30_000 });
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-x9-unlock-after-refund.png`, fullPage: true });
  // Refunding again is refused.
  const again = await creator.page.request.post("/api/refunds", { data: { source: sale.id } });
  expect(again.status()).toBeGreaterThanOrEqual(400);

  await stop();
  expect(errors).toEqual([]);
});
