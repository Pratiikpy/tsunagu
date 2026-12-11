import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import pg from "pg";
import { creatorBlocks, env, onTestnet, person, startMining } from "./helpers";
import { fanSats, payInWallet } from "./lightning-wallet";

/**
 * Paying with Bitcoin Lightning on the other three instant checkouts (PLAN 10.1): an unlock, a shop
 * item and a bill, each by a fan with no account, paid from the CCH spike's regtest LND "fan" wallet
 * through the CCH node in front of the dev hub. `lightning.spec.ts` covers the treat in depth
 * (awake, asleep, refunded); this covers what QA area I found on these three:
 * - F1: a paid Lightning unlock reopens after a reload, with its receipt;
 * - F2: a Lightning shop buyer leaves a way to be reached, and the seller marks it received;
 * - F3: a reload picks up the open invoice instead of making another;
 * - F6: a bill paid with Lightning turns Paid on the payer's screen without a reload;
 * - F8: the order can't change under an open invoice.
 *
 * Needs the spike's nodes running (research/cch-spike, gate-a) and the app started with Lightning
 * set up (WBTC_TYPE_SCRIPT, HUB_POCKET_WBTC_CONTRIBUTION, CCH_RPC_URL, CCH_MIN_INVOICE_EXPIRY_S).
 */

const TTL_S = Number(env.LIGHTNING_TTL_S ?? "300");

async function stranger(browser: Browser, info: TestInfo, errors: string[], label: string) {
  const context = await browser.newContext(info.project.use);
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${label}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
  return { context, page };
}

async function invoiceShown(page: Page): Promise<string> {
  await expect(page.getByTestId("ln-awaiting")).toBeVisible({ timeout: 60_000 });
  return (await page.getByTestId("ln-invoice").textContent())!.trim();
}

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
  await expect(page.getByTestId("wbtc-balance")).toBeVisible({ timeout: 120_000 });
}

test("an unlock, a shop item and a bill paid with Lightning by fans with no account", async ({ browser }, info) => {
  test.skip(onTestnet, "dev chain only: it drives the spike's regtest Lightning nodes");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(2_400_000);
  const errors: string[] = [];
  const stop = startMining();
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const shot = (page: Page, name: string) => page.screenshot({ path: `e2e-shots/${info.project.name}-lns-${name}.png`, fullPage: true });

  // Every run's pages share one address, which may hold 3 unpaid Lightning invoices at a time.
  await expect.poll(async () => Number((await db.query("select count(*) from lightning_orders l join payment_requests r on r.id = l.payment_request_id where r.status = 'open' and r.expires_at > now() and l.fan_paid_at is null")).rows[0].count),
    { timeout: (TTL_S + 60) * 1000, intervals: [5000] }).toBe(0);

  // ---- The creator: a pocket with Lightning on, an unlock, a shop item and a bill. ----
  const creator = await person(await browser.newContext(info.project.use), "ls", errors);
  await creator.page.getByTestId("lightning-row").click({ timeout: 180_000 });
  await expect(creator.page.getByTestId("btc-panel")).toBeVisible();
  await creator.page.getByTestId("turn-on-lightning").click();
  await expect(creator.page.getByTestId("wbtc-balance")).toHaveAttribute("data-sats", "1000", { timeout: 300_000 });

  const fileBytes = Buffer.from(`lightning surfaces ${Date.now()}\n${"a paid file\n".repeat(400)}`);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Unlock/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("File fans unlock").setInputFiles({ name: "surfaces.txt", mimeType: "text/plain", buffer: fileBytes });
  await creator.page.getByLabel("Title").fill("Surface notes");
  await creator.page.getByLabel("Price (CKB)").fill("3");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-unlock-block")).toContainText("Live", { timeout: 180_000 });

  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Shop item/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("Item name").fill("Thread charm");
  await creator.page.getByLabel("Price (CKB)").fill("2");
  // F12: an emptied "In stock" is a question, never a sold-out item.
  await creator.page.getByLabel("In stock").fill("");
  await expect(creator.page.locator(".alert")).toHaveText("How many are in stock? Type a whole number, or switch off Limited stock.");
  await expect(creator.page.getByRole("button", { name: "Save and put it on my page" })).toBeDisabled();
  await creator.page.getByLabel("In stock").fill("5");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-shop-block")).toContainText("Live", { timeout: 60_000 });

  await creator.page.goto("/money");
  await creator.page.getByTestId("money-invoices").click();
  await creator.page.getByRole("link", { name: "New invoice" }).click();
  await creator.page.getByLabel("Client", { exact: true }).fill("Surface Café");
  await creator.page.getByLabel("What it's for").fill("Menu sketches");
  await creator.page.getByLabel("Item 1").fill("Sketches");
  await creator.page.getByTestId("invoice-line").nth(0).getByLabel("Qty").fill("1");
  await creator.page.getByTestId("invoice-line").nth(0).getByLabel("Price each (CKB)").fill("4");
  await creator.page.getByRole("button", { name: /^Create invoice/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/invoices\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const billPath = new URL((await creator.page.getByTestId("pay-link").textContent())!).pathname;

  const blocks = await creatorBlocks(creator.handle);
  const unlockId = blocks.find((b) => b.type === "unlock")!.id;
  const shopId = blocks.find((b) => b.type === "shop_item")!.id;
  await serve(creator.page);

  // ---- Unlock: paid, opened, reloaded, opened again (F1); a reload mid-checkout keeps the invoice (F3). ----
  const fanU = await stranger(browser, info, errors, "unlock-fan");
  await fanU.page.goto(`/${creator.handle}/unlock?b=${unlockId}`);
  await fanU.page.getByTestId("pay-lightning").click();
  const unlockInvoice = await invoiceShown(fanU.page);
  await fanU.page.reload();
  await fanU.page.getByTestId("pay-lightning").click();
  expect(await invoiceShown(fanU.page)).toBe(unlockInvoice);
  const openUnpaid = async () => Number((await db.query("select count(*) from lightning_orders l join payment_requests r on r.id = l.payment_request_id join users u on u.id = r.payee_user_id where u.handle = $1 and l.fan_paid_at is null and r.status = 'open'", [creator.handle])).rows[0].count);
  expect(await openUnpaid()).toBe(1);
  expect((await payInWallet(unlockInvoice)).status).toBe("SUCCEEDED");
  await expect(fanU.page.getByTestId("unlock-opened")).toBeVisible({ timeout: 120_000 });
  await expect(fanU.page.getByTestId("unlock-receipt")).toBeVisible();
  await shot(fanU.page, "1-unlock-opened");
  const download = async () => {
    const [file] = await Promise.all([fanU.page.waitForEvent("download"), fanU.page.getByTestId("unlock-download").click()]);
    return Buffer.from(await (await import("node:fs/promises")).readFile((await file.path())!));
  };
  expect((await download()).equals(fileBytes)).toBe(true);
  await fanU.page.reload();
  await expect(fanU.page.getByTestId("pay-lightning")).toHaveCount(0);
  await fanU.page.getByTestId("unlock-open-lightning").click();
  await expect(fanU.page.getByTestId("unlock-opened")).toBeVisible({ timeout: 60_000 });
  expect((await download()).equals(fileBytes)).toBe(true);
  await shot(fanU.page, "2-unlock-after-reload");

  // ---- Shop: a way to be reached is asked for (F2), the order is locked under the invoice (F8). ----
  const fanS = await stranger(browser, info, errors, "shop-fan");
  await fanS.page.goto(`/${creator.handle}/shop?b=${shopId}`);
  await fanS.page.getByRole("radio").first().click();
  // Under the Lightning floor (ADR-112, read from the page) the button waits, with the reason, until
  // the total grows past it.
  for (let i = 0; i < 4 && await fanS.page.getByTestId("pay-lightning").isDisabled(); i++) {
    await expect(fanS.page.getByTestId("ln-floor")).toContainText("Lightning isn't offered under about");
    const min = BigInt((await fanS.page.getByTestId("ln-floor").getAttribute("data-min"))!);
    expect(min).toBeGreaterThan(0n);
    await fanS.page.getByRole("button", { name: "One more" }).click();
  }
  await expect(fanS.page.getByTestId("pay-lightning")).toBeEnabled();
  await fanS.page.getByTestId("pay-lightning").click();
  await expect(fanS.page.locator(".alert")).toContainText("can reach you");
  await fanS.page.getByTestId("ln-contact").fill("charm-buyer@example.com");
  await fanS.page.getByTestId("pay-lightning").click();
  const shopInvoice = await invoiceShown(fanS.page);
  await expect(fanS.page.getByRole("button", { name: "One more" })).toBeDisabled();
  await shot(fanS.page, "3-shop-awaiting");
  expect((await payInWallet(shopInvoice)).status).toBe("SUCCEEDED");
  await expect(fanS.page.getByTestId("ln-shop-next")).toContainText("how to reach you", { timeout: 120_000 });
  await shot(fanS.page, "4-shop-paid");
  const order = (await db.query("select o.id, o.delivery_note, o.buyer_user_id from shop_orders o where o.block_id = $1", [shopId])).rows[0] as { id: string; delivery_note: string; buyer_user_id: string | null };
  expect(order.buyer_user_id).toBeNull();
  expect(order.delivery_note).toContain("Reach me: charm-buyer@example.com");
  // The seller reaches the buyer from the note, marks it sent, then received for them.
  await creator.page.goto(`/shop-orders/${order.id}`);
  await expect(creator.page.getByText("You mark it received once they have it")).toBeVisible();
  await expect(creator.page.getByText("Reach me: charm-buyer@example.com")).toBeVisible();
  await creator.page.getByRole("button", { name: "Mark as sent" }).click();
  await creator.page.getByTestId("seller-mark-received").click();
  await expect(creator.page.getByTestId("shop-order")).toHaveAttribute("data-status", "received", { timeout: 30_000 });

  // ---- Shop with choices and a discount code, paid with Lightning (ADR-220, ADR-221). ----
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Shop item/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("Item name").fill("Charm, by colour");
  await creator.page.getByLabel("Price (CKB)").fill("2");
  await creator.page.getByTestId("add-variant").click();
  const choiceRows = creator.page.getByTestId("shop-variant");
  await choiceRows.nth(0).getByTestId("variant-label").fill("Red");
  await choiceRows.nth(0).getByTestId("variant-price").fill("2");
  await choiceRows.nth(1).getByTestId("variant-label").fill("Gold");
  await choiceRows.nth(1).getByTestId("variant-price").fill("3");
  await choiceRows.nth(1).getByTestId("variant-stock").fill("9");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-shop-block").filter({ hasText: "Charm, by colour" })).toContainText("Live", { timeout: 60_000 });
  await creator.page.goto("/home/discounts");
  await creator.page.getByTestId("discount-new-code").fill("LNTEN");
  await creator.page.getByTestId("discount-percent").fill("10");
  await creator.page.getByTestId("discount-create").click();
  await expect(creator.page.getByTestId("discount-saved")).toContainText("LNTEN is ready");
  const choiceShopId = (await creatorBlocks(creator.handle)).filter((b) => b.type === "shop_item").map((b) => b.id).find((id) => id !== shopId)!;
  await serve(creator.page);

  const fanC = await stranger(browser, info, errors, "choice-fan");
  await fanC.page.goto(`/${creator.handle}/shop?b=${choiceShopId}`);
  await fanC.page.getByTestId("variant-choice").filter({ hasText: "Gold" }).click();
  await fanC.page.getByRole("radio", { name: /Meet-up/ }).click();
  await fanC.page.getByTestId("code-open").click();
  await fanC.page.getByTestId("code-input").fill("lnten");
  await fanC.page.getByTestId("code-apply").click();
  await expect(fanC.page.getByTestId("code-line")).toContainText("LNTEN");
  // Under the Lightning floor the button waits; one more each time, the code re-priced each time.
  for (let i = 0; i < 6 && await fanC.page.getByTestId("pay-lightning").isDisabled(); i++) {
    await fanC.page.getByRole("button", { name: "One more" }).click();
    await expect(fanC.page.getByTestId("code-line")).toContainText("LNTEN");
  }
  const units = Number((await fanC.page.getByTestId("quantity").textContent())!.trim());
  const expected = 3n * 100_000_000n * BigInt(units) - (3n * 100_000_000n * BigInt(units)) / 10n;
  await fanC.page.getByTestId("pay-lightning").click();
  await fanC.page.getByTestId("ln-contact").fill("gold-charm@example.com");
  await fanC.page.getByTestId("pay-lightning").click();
  const choiceInvoice = await invoiceShown(fanC.page);
  await shot(fanC.page, "3b-shop-choice-code-awaiting");
  expect((await payInWallet(choiceInvoice)).status).toBe("SUCCEEDED");
  await expect(fanC.page.getByTestId("ln-shop-next")).toBeVisible({ timeout: 120_000 });
  // Source of truth: the order's choice and code, and the Lightning order priced at the discounted total.
  const truth = (await db.query(`select d.variant_label, d.discount_code, d.discount_amount, d.list_total, l.price_amount, l.price_asset, r.status, rc.public_slug
      from shop_orders o join shop_order_details d on d.order_id = o.id join payment_requests r on r.id = o.payment_request_id
      join lightning_orders l on l.payment_request_id = r.id left join receipts rc on rc.payment_request_id = r.id where o.block_id = $1`, [choiceShopId])).rows[0] as
    { variant_label: string; discount_code: string; discount_amount: string; list_total: string; price_amount: string; price_asset: string; status: string; public_slug: string | null };
  expect(truth).toMatchObject({ variant_label: "Gold", discount_code: "LNTEN", price_asset: "ckb" });
  expect(BigInt(truth.price_amount)).toBe(expected);
  expect(BigInt(truth.list_total) - BigInt(truth.discount_amount)).toBe(expected);
  await expect.poll(async () => (await db.query("select r.status from shop_orders o join payment_requests r on r.id = o.payment_request_id where o.block_id = $1", [choiceShopId])).rows[0]?.status, { timeout: 120_000 }).toBe("paid");
  const slug = (await db.query("select rc.public_slug from shop_orders o join receipts rc on rc.payment_request_id = o.payment_request_id where o.block_id = $1", [choiceShopId])).rows[0]?.public_slug as string;
  await creator.page.goto(`/r/${slug}`);
  await expect(creator.page.getByTestId("receipt-variant")).toHaveText("Gold");
  await expect(creator.page.locator(".ticket-row", { hasText: "Code LNTEN" })).toBeVisible();
  await shot(creator.page, "3c-shop-choice-code-receipt");
  await serve(creator.page);

  // ---- Bill: paid with Lightning, and the payer's screen turns Paid without a reload (F6). ----
  const client = await stranger(browser, info, errors, "bill-client");
  await client.page.goto(billPath);
  await client.page.getByTestId("pay-lightning").click();
  const billInvoice = await invoiceShown(client.page);
  const before = await fanSats();
  expect((await payInWallet(billInvoice)).status).toBe("SUCCEEDED");
  await expect(client.page.getByTestId("bill")).toHaveAttribute("data-state", "paid", { timeout: 120_000 });
  await expect(client.page.getByText("Waiting")).toHaveCount(0);
  await shot(client.page, "5-bill-paid");
  expect(await fanSats()).toBeLessThan(before);
  expect((await db.query("select status from invoices where slug = $1", [billPath.split("/").pop()])).rows[0]?.status).toBe("paid");

  await db.end();
  await stop();
  expect(errors).toEqual([]);
});
