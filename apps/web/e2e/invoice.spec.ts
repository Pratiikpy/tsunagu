import { expect, test, type Page } from "@playwright/test";
import { hubChannel, person, startMining } from "./helpers";

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

/** Invoices: billed from a private link, paid once, Paid for both sides with a public receipt. */
test("an invoice is paid from its link exactly once, and a cancelled one cannot be paid", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;

  async function newInvoice(client: string, lines: Array<[string, string, string]>) {
    await creator.page.goto("/money");
    await creator.page.getByTestId("money-invoices").click();
    await creator.page.getByRole("link", { name: "New invoice" }).click();
    await creator.page.getByLabel("Client", { exact: true }).fill(client);
    await creator.page.getByLabel("What it's for").fill("Custom sticker of a cat");
    for (const [i, [desc, qty, price]] of lines.entries()) {
      if (i > 0) await creator.page.getByRole("button", { name: "Add an item" }).click();
      await creator.page.getByLabel(`Item ${i + 1}`).fill(desc);
      await creator.page.getByTestId("invoice-line").nth(i).getByLabel("Qty").fill(qty);
      await creator.page.getByTestId("invoice-line").nth(i).getByLabel("Price each (CKB)").fill(price);
    }
    await creator.page.getByLabel("Note to client (optional)").fill("Proofs go out two days after you pay.");
    await creator.page.getByLabel(/^Client contact/).fill("kuro@example.com");
    // A price below 1 CKB is refused with a reason, not a silent grey button.
    await creator.page.getByTestId("invoice-line").nth(0).getByLabel("Price each (CKB)").fill("0.5");
    await expect(creator.page.getByTestId("invoice-problem")).toHaveText("Each item costs between 1 and 100,000 CKB");
    await creator.page.getByTestId("invoice-line").nth(0).getByLabel("Price each (CKB)").fill(lines[0]![2]);
    await expect(creator.page.getByTestId("invoice-problem")).toHaveCount(0);
    await creator.page.getByRole("button", { name: /^Create invoice/ }).click();
    await expect(creator.page).toHaveURL(/\/home\/invoices\/[0-9a-f-]{36}$/, { timeout: 60_000 });
    return new URL((await creator.page.getByTestId("pay-link").textContent())!).pathname;
  }

  const billPath = await newInvoice("Kuro's owner", [["Sticker design", "1", "4"], ["Proof sheet", "2", "1"]]);
  await expect(creator.page.getByTestId("bill-total")).toHaveText("6 CKB");
  // The contact the creator noted is shown to her, never on the bill her client opens.
  await expect(creator.page.getByTestId("invoice-contact")).toContainText("kuro@example.com");
  await serve(creator.page);
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);

  const client = await person(await browser.newContext(info.project.use), "v", errors);
  await client.page.goto(billPath);
  await expect(client.page.getByTestId("bill")).toHaveAttribute("data-state", "open");
  await expect(client.page.locator("body")).not.toContainText("kuro@example.com");
  await client.page.screenshot({ path: `e2e-shots/${info.project.name}-50-bill.png`, fullPage: true });
  await client.page.getByRole("button", { name: "Pay 6 CKB" }).click();
  // Fail fast: the bill turns Paid, or the page says what went wrong.
  await expect(client.page.locator(".alert, [data-testid='bill'][data-state='paid']").first()).toBeVisible({ timeout: 300_000 });
  await expect(client.page.locator(".alert")).toHaveCount(0);
  // 5 CKB less the 1% fee reached the creator, exactly.
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(594_000_000n);
  // The receipt is public and says what was paid.
  const receipt = (await client.page.getByTestId("bill-paid").getByRole("link").getAttribute("href"))!;
  const anon = await (await browser.newContext(info.project.use)).newPage();
  await anon.goto(receipt);
  await expect(anon.locator("body")).toContainText("6 CKB");
  // Paying again is refused, and the creator sees it paid.
  expect((await client.page.request.post(`/api/bills${billPath.replace("/bill", "")}/pay`)).status()).toBe(409);
  await creator.page.goto("/home/invoices");
  await expect(creator.page.getByTestId("invoice-row").first()).toHaveAttribute("data-state", "paid");
  await expect(creator.page.getByTestId("invoice-row").first().getByTestId("invoice-contact")).toHaveText("kuro@example.com");
  await expect(creator.page.getByTestId("invoices-paid")).toHaveText("6 CKB");

  // A cancelled invoice says so and cannot be paid.
  const second = await newInvoice("Mochi Café", [["Menu doodles", "1", "2"]]);
  await creator.page.getByRole("button", { name: "Cancel this invoice" }).click();
  await expect(creator.page.getByTestId("bill")).toHaveAttribute("data-state", "void");
  await client.page.goto(second);
  await expect(client.page.getByText("cancelled this bill")).toBeVisible();
  expect((await client.page.request.post(`/api/bills${second.replace("/bill", "")}/pay`)).status()).toBe(409);
  // A made-up link finds nothing.
  expect((await anon.request.get("/bill/AAAAAAAAAAAAAAAAAAAAAAAA")).status()).toBe(404);
  await stop();
  expect(errors).toEqual([]);
});
