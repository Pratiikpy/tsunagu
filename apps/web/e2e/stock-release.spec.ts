import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, person, rpc, signUp, startMining } from "./helpers";
import { tokenCipher } from "@tsunagu/payments";

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

/**
 * QA area C, finding 3 (8 Dec): every failed or walked-away checkout held a unit for an hour, so
 * anyone signed in could empty a seller's stock without paying and real buyers read "Sold out".
 *
 * Now a checkout the buyer's pocket could not pay is given up at once (POST …/abandon), and one
 * nobody paid is given up after two minutes, each only after the hub confirms nothing is on its
 * way and the creator's invoice is cancelled, so a late payment can never take a resold unit.
 * While a unit is in someone's unpaid checkout, the page and the API say so instead of "Sold out".
 * Time is moved by editing the checkout's creation time in the dev database.
 */
test("stock held by unpaid checkouts comes back, and the screens say where it is meanwhile", async ({ browser }, info) => {
  test.skip(onTestnet, "dev chain only: it reads the server's database");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const creator = await person(await browser.newContext(info.project.use), "st", errors);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Shop item/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const blockId = creator.page.url().split("/").pop()!;
  await creator.page.getByLabel("Item name").fill("Last postcard");
  await creator.page.getByLabel("Price (CKB)").fill("3");
  await creator.page.getByLabel("Most per order").fill("1");
  await creator.page.getByLabel("In stock").fill("1");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-shop-block")).toContainText("Live", { timeout: 60_000 });
  await serve(creator.page);
  const shop = `/${creator.handle}/shop?b=${blockId}`;
  const invoiceStatus = async (hash: string) => {
    const row = (await db.query("select p.token_ciphertext from pockets p join users u on u.id = p.user_id where u.handle = $1 and p.role = 'main' and p.status = 'active'", [creator.handle])).rows[0] as { token_ciphertext: string };
    const token = tokenCipher(env.TOKEN_KEY!).decrypt(row.token_ciphertext);
    return ((await rpc(env.HUB_RPC_URL!, "get_invoice", [{ payment_hash: hash }], token)) as { status: string }).status;
  };
  const checkout = async (page: Page, key: string) => {
    const r = await page.request.post(`/api/shop/${blockId}/buy`, { headers: { "idempotency-key": key }, data: { quantity: 1, deliveryId: "meetup", note: "" } });
    return { status: r.status(), body: (await r.json()) as { id?: string; paymentHash?: string; error?: string } };
  };

  // 1. A buyer starts a checkout their pocket can't pay, and the page gives it up at once.
  const failing = await signUp(await browser.newContext(info.project.use), "sf", errors);
  const first = await checkout(failing.page, "fail-1");
  expect(first.status).toBe(200);
  const reserved = await (await browser.newContext(info.project.use)).newPage();
  await reserved.goto(shop);
  await expect(reserved.getByTestId("sold-out")).toContainText("Sold out for now");
  await expect(reserved.getByTestId("sold-out")).toContainText("in someone's checkout");
  await reserved.screenshot({ path: `e2e-shots/${info.project.name}-stock-in-checkout.png`, fullPage: true });
  const given = await failing.page.request.post(`/api/payment-requests/${first.body.id}/abandon`);
  expect(await given.json()).toMatchObject({ status: "failed" });
  expect(await invoiceStatus(first.body.paymentHash!)).toBe("Cancelled");
  await reserved.reload();
  await expect(reserved.getByText("1 left")).toBeVisible();
  // Only the payer may give a checkout up.
  const walker = await signUp(await browser.newContext(info.project.use), "sw", errors);
  const second = await checkout(walker.page, "walk-1");
  expect(second.status).toBe(200);
  expect((await failing.page.request.post(`/api/payment-requests/${second.body.id}/abandon`)).status()).toBe(404);

  // 2. Someone else is refused while the unit is in that checkout, told why and that it comes back.
  const buyer = await signUp(await browser.newContext(info.project.use), "sb", errors);
  const refused = await checkout(buyer.page, "buy-1");
  expect(refused.status).toBe(409);
  expect(refused.body.error).toContain("in someone's checkout");

  // 3. The walker never pays. Two minutes later the unit is back: the checkout is given up, her
  //    invoice cancelled, and the next buyer gets it.
  await db.query("update payment_requests set created_at = now() - interval '3 minutes' where id = $1", [second.body.id]);
  await reserved.reload();
  await expect(reserved.getByText("1 left")).toBeVisible({ timeout: 60_000 });
  expect(((await db.query("select status from payment_requests where id = $1", [second.body.id])).rows[0] as { status: string }).status).toBe("failed");
  expect(await invoiceStatus(second.body.paymentHash!)).toBe("Cancelled");
  expect((await checkout(buyer.page, "buy-2")).status).toBe(200);

  await db.end();
  await stop();
  expect(errors).toEqual([]);
});
