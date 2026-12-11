import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, hubChannel, person, startMining } from "./helpers";

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

async function dbRow<T>(sql: string, args: unknown[]): Promise<T | undefined> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try { return (await db.query(sql, args)).rows[0] as T | undefined; } finally { await db.end(); }
}

/**
 * Shop choices and discount codes (ADR-220, ADR-221): a creator sells a tee in two sizes, each
 * with its own price and stock, and makes two codes. A fan pays the discounted total exactly; the
 * hub credits the creator that total less 1%; the order and the receipt name the size and the code;
 * a size that sells out can't be picked; a one-use code is refused once used; a careless code is
 * refused in words before anything is paid.
 */
test("a shop item with sizes and discount codes charges exactly the discounted total", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;

  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Shop item/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("Item name").fill("Bunny tee");
  await creator.page.getByLabel("Price (CKB)").fill("5");
  await creator.page.getByTestId("add-variant").click();
  const rows = creator.page.getByTestId("shop-variant");
  await expect(rows).toHaveCount(2);
  await rows.nth(0).getByTestId("variant-label").fill("S");
  await rows.nth(0).getByTestId("variant-price").fill("5");
  await rows.nth(0).getByTestId("variant-stock").fill("1");
  await rows.nth(1).getByTestId("variant-label").fill("L");
  await rows.nth(1).getByTestId("variant-price").fill("6");
  await rows.nth(1).getByTestId("variant-stock").fill("");
  // With choices, the item-wide stock switch is gone: stock is per choice.
  await expect(creator.page.getByText("Limited stock")).toHaveCount(0);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-x1-shop-choices-editor.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-shop-block")).toContainText("Live", { timeout: 60_000 });
  await expect(creator.page.getByTestId("home-shop-block")).toContainText("from 5 CKB");

  // Two codes: 10% off everything, and 1 CKB off once.
  await creator.page.goto("/home/discounts");
  await creator.page.getByTestId("discount-new-code").fill("ten");
  await creator.page.getByTestId("discount-percent").fill("10");
  await creator.page.getByTestId("discount-create").click();
  await expect(creator.page.getByTestId("discount-saved")).toContainText("TEN is ready");
  await creator.page.getByTestId("discount-new-code").fill("ONCE");
  await creator.page.getByTestId("discount-kind-fixed").click();
  await creator.page.getByTestId("discount-amount").fill("1");
  await creator.page.getByTestId("discount-max").fill("1");
  await creator.page.getByTestId("discount-create").click();
  await expect(creator.page.getByTestId("discount-code")).toHaveCount(2);
  // A careless code: refused in words, nothing saved.
  await creator.page.getByTestId("discount-new-code").fill("NO GOOD");
  await creator.page.getByTestId("discount-create").click();
  await expect(creator.page.locator(".alert")).toContainText("letters, numbers or dashes");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-x2-discount-codes.png`, fullPage: true });

  await serve(creator.page);
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);

  const fan = await person(await browser.newContext(info.project.use), "v", errors);
  const block = (await dbRow<{ id: string }>("select b.id from blocks b join users u on u.id = b.user_id where u.handle = $1 and b.type = 'shop_item'", [creator.handle]))!;
  await fan.page.goto(`/${creator.handle}/shop?b=${block.id}`);
  await expect(fan.page.getByTestId("variant-choice")).toHaveCount(2);
  await fan.page.getByTestId("variant-choice").filter({ has: fan.page.locator("strong", { hasText: /^L$/ }) }).click();
  await fan.page.getByRole("button", { name: "One more" }).click();
  await expect(fan.page.getByTestId("shop-total")).toHaveText("12 CKB");
  // A made-up code is refused before paying, in words, and the total is unchanged.
  await fan.page.getByTestId("code-open").click();
  await fan.page.getByTestId("code-input").fill("nope");
  await fan.page.getByTestId("code-apply").click();
  await expect(fan.page.getByTestId("code-error")).toContainText("doesn't exist");
  await expect(fan.page.getByTestId("shop-total")).toHaveText("12 CKB");
  await fan.page.getByTestId("code-input").fill("ten");
  await fan.page.getByTestId("code-apply").click();
  await expect(fan.page.getByTestId("code-line")).toContainText("TEN");
  await expect(fan.page.getByTestId("code-line")).toContainText("−1.2 CKB");
  await expect(fan.page.getByTestId("shop-total")).toHaveText("10.8 CKB");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-x3-shop-code-checkout.png`, fullPage: true });
  await fan.page.getByRole("button", { name: "Pay 10.8 CKB" }).click();
  await expect(fan.page.getByTestId("shop-order")).toHaveAttribute("data-paid", "paid", { timeout: 300_000 });
  await expect(fan.page.getByTestId("order-variant")).toContainText("L");
  await expect(fan.page.getByTestId("order-discount")).toContainText("TEN");
  const orderId = new URL(fan.page.url()).pathname.split("/").pop()!;
  // 10.8 CKB less the 1% fee reached the creator, exactly.
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(1_069_200_000n);

  // Source of truth: the order's details and its payment.
  const truth = (await dbRow<{ variant_label: string; discount_code: string; discount_amount: string; list_total: string; asset_amount: string; platform_fee: string; public_slug: string }>(
    `select d.variant_label, d.discount_code, d.discount_amount, d.list_total, r.asset_amount, r.platform_fee, rc.public_slug
       from shop_order_details d join shop_orders o on o.id = d.order_id join payment_requests r on r.id = o.payment_request_id
       join receipts rc on rc.payment_request_id = r.id where d.order_id = $1`, [orderId]))!;
  expect(truth).toMatchObject({ variant_label: "L", discount_code: "TEN", discount_amount: "120000000", list_total: "1200000000" });
  expect(BigInt(truth.asset_amount) + BigInt(truth.platform_fee)).toBe(1_080_000_000n);

  // The receipt: the size and the code for the buyer; a stranger sees only that a code was used.
  await fan.page.goto(`/r/${truth.public_slug}`);
  await expect(fan.page.getByTestId("receipt-variant")).toHaveText("L");
  await expect(fan.page.locator(".ticket-row", { hasText: "Code TEN" })).toContainText("−1.2 CKB");
  const stranger = await browser.newContext(info.project.use);
  const sp = await stranger.newPage();
  await sp.goto(`/r/${truth.public_slug}`);
  await expect(sp.locator(".ticket-row", { hasText: "Discount code" })).toContainText("−1.2 CKB");
  await expect(sp.getByText("Code TEN")).toHaveCount(0);
  await stranger.close();

  // The one-use code, then the last S: a second fan uses both.
  const fan2 = await person(await browser.newContext(info.project.use), "w", errors);
  await fan2.page.goto(`/${creator.handle}/shop?b=${block.id}`);
  await fan2.page.getByTestId("variant-choice").filter({ has: fan2.page.locator("strong", { hasText: /^S$/ }) }).click();
  await fan2.page.getByTestId("code-open").click();
  await fan2.page.getByTestId("code-input").fill("ONCE");
  await fan2.page.getByTestId("code-apply").click();
  await expect(fan2.page.getByTestId("shop-total")).toHaveText("4 CKB");
  await fan2.page.getByRole("button", { name: "Pay 4 CKB" }).click();
  await expect(fan2.page.getByTestId("shop-order")).toHaveAttribute("data-paid", "paid", { timeout: 300_000 });

  // S is sold out now, and ONCE is used up: both refused in words, nothing charged.
  await fan.page.goto(`/${creator.handle}/shop?b=${block.id}`);
  await expect(fan.page.getByTestId("variant-choice").filter({ has: fan.page.locator("strong", { hasText: /^S$/ }) })).toBeDisabled();
  await expect(fan.page.getByTestId("variant-choice").filter({ has: fan.page.locator("strong", { hasText: /^S$/ }) })).toContainText("Sold out");
  await fan.page.getByTestId("code-open").click();
  await fan.page.getByTestId("code-input").fill("ONCE");
  await fan.page.getByTestId("code-apply").click();
  await expect(fan.page.getByTestId("code-error")).toContainText("used up");
  const sId = (await dbRow<{ id: string }>("select v->>'id' as id from blocks b, jsonb_array_elements(b.config->'variants') v where b.id = $1 and v->>'label' = 'S'", [block.id]))!.id;
  const quote = await fan.page.request.post(`/api/shop/${block.id}/buy`, { headers: { "idempotency-key": crypto.randomUUID() }, data: { quantity: 1, deliveryId: "meetup", variantId: sId } });
  expect(quote.status()).toBe(409);
  expect((await quote.json() as { error: string }).error).toContain("S is sold out");
  const noChoice = await fan.page.request.post(`/api/shop/${block.id}/quote`, { data: { quantity: 1, deliveryId: "meetup" } });
  expect(noChoice.status()).toBe(200);
  expect(await noChoice.json()).toEqual({ error: "Choose which one you want", refused: 400 });

  // The creator's list shows the uses; the orders list names size and code.
  await creator.page.goto("/home/discounts");
  await expect(creator.page.getByTestId("discount-code").filter({ hasText: "ONCE" }).getByTestId("discount-uses")).toHaveText("1 of 1 uses");
  await expect(creator.page.getByTestId("discount-code").filter({ hasText: "ONCE" })).toContainText("Used up");
  await creator.page.goto("/home/shop-orders");
  await expect(creator.page.getByTestId("order-to-send").filter({ hasText: "(L)" })).toContainText("with code TEN");
  // Both spreadsheets name the choice and the code (the seller's orders, and her money records).
  const sheet = (await (await creator.page.request.get("/api/shop/orders/export")).text()).trim().split("\r\n");
  expect(sheet[0]).toContain('"Choice","How many","Delivery","Note","Before discount","Discount code","Discount","Paid"');
  expect(sheet.find((l) => l.includes('"TEN"'))).toMatch(/"Bunny tee","L","2","Meet-up","","12","TEN","1\.2","10\.8","CKB","To send"/);
  expect(sheet.find((l) => l.includes('"ONCE"'))).toMatch(/"Bunny tee","S","1",.*"5","ONCE","1","4","CKB"/);
  const money = (await (await creator.page.request.get("/api/money/export")).text()).trim().split("\r\n");
  expect(money[0]).toMatch(/"Asset","Choice","Discount code","Discount"$/);
  expect(money.find((l) => l.includes('"TEN"'))).toMatch(/"CKB","L","TEN","1\.2"$/);

  stop();
  expect(errors).toEqual([]);
});
