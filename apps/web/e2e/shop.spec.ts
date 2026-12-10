import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, hubChannel, person, startMining } from "./helpers";

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

/**
 * Shop item: stock that sells out, a courier fee, the pay link and QR code, the embed card, and the
 * paid → sent → received journey with the right person allowed at each step.
 */
test("a shop item sells out, is paid exactly, and moves from paid to sent to received", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;

  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Shop item/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const editUrl = creator.page.url();
  await creator.page.getByLabel("Item name").fill("Winter sticker pack");
  await creator.page.getByLabel("Price (CKB)").fill("4");
  await creator.page.getByLabel("Most per order").fill("2");
  await creator.page.getByLabel("In stock").fill("2");
  await creator.page.getByRole("button", { name: "Add courier" }).click();
  await creator.page.getByLabel("Where you send to").fill("Courier anywhere in Japan");
  await creator.page.getByLabel("Delivery fee (CKB)").fill("1");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-shop-block")).toContainText("Live", { timeout: 60_000 });

  // Live: the editor now shows the pay link, a QR code, and an embed card that may be framed.
  await creator.page.goto(editUrl);
  const payLink = (await creator.page.getByTestId("pay-link").textContent())!;
  // The shared link carries a short reference, not the 36-character id (QA visual audit #26).
  expect(payLink).toMatch(/\/shop\?b=[0-9a-hjkmnp-tv-z]{7,20}$/);
  await expect(creator.page.getByTestId("qr").locator("svg")).toBeVisible();
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-48-shop-share.png`, fullPage: true });
  const embedPath = new URL((await creator.page.getByLabel("Embed code").inputValue()).match(/src="([^"]+)"/)![1]!).pathname;
  const embed = await creator.page.request.get(embedPath);
  expect(embed.status()).toBe(200);
  expect(embed.headers()["x-frame-options"]).toBeUndefined();
  expect(embed.headers()["content-security-policy"]).toContain("frame-ancestors *");
  expect((await creator.page.request.get(new URL(payLink).pathname + new URL(payLink).search)).headers()["x-frame-options"]).toBe("DENY");

  await serve(creator.page);
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);

  // The fan scans the QR code (opens the pay link), buys both units by courier.
  const fan = await person(await browser.newContext(info.project.use), "v", errors);
  await fan.page.goto(new URL(payLink).pathname + new URL(payLink).search);
  await fan.page.getByRole("button", { name: "One more" }).click();
  await fan.page.getByRole("radio", { name: /Courier anywhere in Japan/ }).click();
  await expect(fan.page.getByTestId("shop-total")).toHaveText("9 CKB");
  await fan.page.getByRole("button", { name: "Pay 9 CKB" }).click();
  await expect(fan.page.locator(".alert")).toHaveText("Where should it be sent? Add the address.");
  await fan.page.getByLabel(/Ship to/).fill("Unit 4B, 12 Maple St, Osaka");
  await fan.page.getByRole("button", { name: "Pay 9 CKB" }).click();
  await expect(fan.page.getByTestId("shop-order").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  await expect(fan.page.getByTestId("shop-order")).toHaveAttribute("data-paid", "paid", { timeout: 120_000 });
  const orderUrl = new URL(fan.page.url()).pathname;
  // 9 CKB less the 1% fee reached the creator, exactly.
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(891_000_000n);

  // The receipt names what was bought and how many, not just "Shop order" (QA area C, finding 6),
  // and shows the time in the reader's own zone (ADR-49), not UTC.

  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const slug = ((await db.query("select r.public_slug from receipts r join shop_orders o on o.payment_request_id = r.payment_request_id where o.id = $1", [orderUrl.split("/").pop()])).rows[0] as { public_slug: string }).public_slug;
  await db.end();
  await fan.page.goto(`/r/${slug}`);
  await expect(fan.page.locator(".ticket-row", { hasText: "Item" })).toContainText("Winter sticker pack × 2");
  await expect(fan.page.locator(".ticket-row", { hasText: "Time" })).not.toContainText("UTC");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-48b-shop-receipt.png`, fullPage: true });
  await fan.page.goto(orderUrl);

  // Both units are gone: the next visitor sees it sold out, and the API refuses another order.
  const late = await person(await browser.newContext(info.project.use), "w", errors);
  await late.page.goto(new URL(payLink).pathname + new URL(payLink).search);
  await expect(late.page.getByTestId("sold-out")).toBeVisible();
  const blockId = new URL(editUrl).pathname.split("/").pop()!;
  const refused = await late.page.request.post(`/api/shop/${blockId}/buy`, { headers: { "idempotency-key": "late" }, data: { quantity: 1, deliveryId: "meetup", note: "" } });
  expect(refused.status()).toBe(409);
  // A stranger cannot see or move the order; the buyer cannot mark it sent.
  expect((await late.page.request.get(orderUrl)).status()).toBe(404);
  const orderId = orderUrl.split("/").pop()!;
  expect((await late.page.request.patch(`/api/shop/orders/${orderId}`, { data: { action: "send" } })).status()).toBe(404);
  expect((await fan.page.request.patch(`/api/shop/orders/${orderId}`, { data: { action: "send" } })).status()).toBe(409);
  // Before it is sent, the buyer has nothing to confirm: no "I got it", and the API refuses it too.
  await expect(fan.page.getByTestId("shop-wait-send")).toBeVisible();
  await expect(fan.page.getByRole("button", { name: "I got it" })).toHaveCount(0);
  const early = await fan.page.request.patch(`/api/shop/orders/${orderId}`, { data: { action: "receive" } });
  expect(early.status()).toBe(409);
  expect(((await early.json()) as { error: string }).error).toContain("hasn't sent it yet");

  // The creator sends it with a tracking note; the buyer sees it and confirms receipt.
  await creator.page.goto("/home/shop-orders");
  await creator.page.getByTestId("order-to-send").click();
  await expect(creator.page.getByText("Unit 4B, 12 Maple St, Osaka")).toBeVisible();
  await creator.page.getByLabel(/A note for/).fill("Yamato tracking 4417-2290");
  await creator.page.getByRole("button", { name: "Mark as sent" }).click();
  await expect(creator.page.getByTestId("shop-order")).toHaveAttribute("data-status", "sent");
  await fan.page.reload();
  await expect(fan.page.getByText("Yamato tracking 4417-2290")).toBeVisible();
  await fan.page.getByRole("button", { name: "I got it" }).click();
  await expect(fan.page.getByTestId("shop-order")).toHaveAttribute("data-status", "received");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-49-shop-received.png`, fullPage: true });
  // The seller's list files it where its state says: received, not still "sent".
  await creator.page.goto("/home/shop-orders");
  await expect(creator.page.getByRole("region", { name: "Received" })).toContainText("Received · 1");
  await expect(creator.page.getByRole("region", { name: "Sent" })).toHaveCount(0);
  await stop();
  expect(errors).toEqual([]);
});
